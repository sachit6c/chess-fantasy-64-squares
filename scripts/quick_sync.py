#!/usr/bin/env python3
"""Quick sync: fetch all Lichess rounds and upsert into Supabase using anon key."""
import json
import re
import ssl
import time
import urllib.request

SUPABASE_URL = "https://gmmixhwvpochyoxqiqck.supabase.co"
SUPABASE_KEY = "sb_publishable_HMPiPJZ5WVBjPPh6pm9i3w_11AEKpss"
LICHESS_BASE = "https://lichess.org/api"
TOURNAMENT_ID = "candidates-2026"
BROADCAST_ID = "BLA70Vds"

# Workaround for macOS Python SSL cert issue
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

SB_HEADERS = {
    "apikey": SUPABASE_KEY,
    "Authorization": f"Bearer {SUPABASE_KEY}",
    "Content-Type": "application/json",
    "Prefer": "resolution=merge-duplicates",
}


def sb_get(table, params=""):
    url = f"{SUPABASE_URL}/rest/v1/{table}?{params}"
    headers = {k: v for k, v in SB_HEADERS.items() if k != "Prefer"}
    req = urllib.request.Request(url, headers=headers)
    return json.loads(urllib.request.urlopen(req, context=ctx).read())


def sb_upsert(table, rows):
    url = f"{SUPABASE_URL}/rest/v1/{table}"
    data = json.dumps(rows).encode()
    req = urllib.request.Request(url, data=data, method="POST", headers=SB_HEADERS)
    try:
        resp = urllib.request.urlopen(req, context=ctx)
        return resp.status
    except urllib.error.HTTPError as e:
        print(f"  ERROR {e.code}: {e.read().decode()}")
        return e.code


def fetch_json(url):
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    return json.loads(urllib.request.urlopen(req, context=ctx).read())


def fetch_pgn(round_id):
    req = urllib.request.Request(
        f"{LICHESS_BASE}/broadcast/round/{round_id}.pgn",
        headers={"Accept": "application/x-chess-pgn"},
    )
    return urllib.request.urlopen(req, context=ctx).read().decode()


def name_variants(name):
    name = name.strip()
    variants = [name.lower()]
    if "," in name:
        parts = [p.strip() for p in name.split(",", 1)]
        variants.append(f"{parts[1]} {parts[0]}".lower())
    else:
        parts = name.split()
        if len(parts) >= 2:
            last = parts[-1]
            first = " ".join(parts[:-1])
            variants.append(f"{last}, {first}".lower())
    return variants


def main():
    # 1. Get players
    print("Fetching players from Supabase...")
    players = sb_get("players", "select=id,name,lichess_username")
    name_to_id = {}
    for p in players:
        for v in name_variants(p["name"]):
            name_to_id[v] = p["id"]
        if p.get("lichess_username"):
            name_to_id[p["lichess_username"].lower()] = p["id"]

    # Force canonical mappings for players whose PGN names produce wrong slugs
    name_to_id["praggnanandhaa r"] = "r-praggnanandhaa"
    name_to_id["r praggnanandhaa"] = "r-praggnanandhaa"
    name_to_id["r, praggnanandhaa"] = "r-praggnanandhaa"
    name_to_id["wei, yi"] = "wei-yi"
    name_to_id["yi wei"] = "wei-yi"
    name_to_id["yi, wei"] = "wei-yi"

    print(f"  {len(players)} players, {len(name_to_id)} name variants")

    # 2. Get broadcast rounds
    print("\nFetching broadcast from Lichess...")
    broadcast = fetch_json(f"{LICHESS_BASE}/broadcast/{BROADCAST_ID}")
    rounds = broadcast["rounds"]
    print(f"  {len(rounds)} rounds found")

    # 3. Upsert rounds
    print("\nUpserting rounds...")
    round_rows = []
    for idx, r in enumerate(rounds, 1):
        finished = r.get("finished", False)
        ongoing = r.get("ongoing", False)
        status = "completed" if finished else ("live" if ongoing else "upcoming")
        round_rows.append({
            "id": f"{TOURNAMENT_ID}-r{idx}",
            "tournament_id": TOURNAMENT_ID,
            "round_number": idx,
            "lichess_round_id": r["id"],
            "status": status,
        })
        print(f"  R{idx}: {status} ({r['id']})")
    code = sb_upsert("rounds", round_rows)
    print(f"  Rounds upsert: HTTP {code}")

    # 4. Sync games
    print("\nSyncing games...")
    header_re = re.compile(r'\[(\w+)\s+"([^"]*)"\]')
    total = 0

    for idx, r in enumerate(rounds, 1):
        if not r.get("finished") and not r.get("ongoing"):
            continue

        round_db_id = f"{TOURNAMENT_ID}-r{idx}"
        pgn = fetch_pgn(r["id"])
        time.sleep(0.3)

        game_blocks = re.split(r"\n\n(?=\[)", pgn.strip())
        game_rows = []

        for block in game_blocks:
            headers = {}
            for m in header_re.finditer(block):
                headers[m.group(1)] = m.group(2)

            white = headers.get("White", "")
            black = headers.get("Black", "")
            result = headers.get("Result", "*")

            white_id = next(
                (name_to_id.get(v) for v in name_variants(white) if name_to_id.get(v)),
                None,
            )
            black_id = next(
                (name_to_id.get(v) for v in name_variants(black) if name_to_id.get(v)),
                None,
            )

            if not white_id or not black_id:
                print(f"  WARNING: Unmapped: {white} vs {black}")
                continue

            game_rows.append({
                "id": f"{round_db_id}_{white_id}_{black_id}",
                "round_id": round_db_id,
                "white_player_id": white_id,
                "black_player_id": black_id,
                "result": result,
                "pgn": block.strip(),
            })

        if game_rows:
            code = sb_upsert("games", game_rows)
            print(f"  R{idx}: {len(game_rows)} games -> HTTP {code}")
            total += len(game_rows)

    print(f"\nDone! {total} games synced.")


if __name__ == "__main__":
    main()
