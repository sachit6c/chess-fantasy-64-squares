#!/usr/bin/env python3
"""
scripts/setup_candidates_2026.py
One-time setup: seed FIDE Candidates 2026 (Open) with live data from Lichess.

Steps:
  1. Update tournament record -> status=live, current_round=5, lichess_broadcast_id=BLA70Vds
  2. Find or create each of the 8 players in the players table
  3. Link all 8 to candidates-2026 in tournament_players
  4. Sync all completed/live rounds via Lichess broadcast API
  5. Keep updating: python scripts/sync_broadcast.py BLA70Vds candidates-2026 --current-round-only

Usage:
    python scripts/setup_candidates_2026.py           # full write
    python scripts/setup_candidates_2026.py --dry-run # preview only

Requirements:
    pip install requests supabase python-dotenv
"""

import argparse
import os
import re
import sys
import time

import requests
from dotenv import load_dotenv

load_dotenv()

from supabase import create_client

TOURNAMENT_ID        = "candidates-2026"
LICHESS_BROADCAST_ID = "BLA70Vds"   # FIDE Candidates 2026: Open on Lichess
CURRENT_ROUND        = 5
LICHESS_BASE         = "https://lichess.org/api"
REQ_HEADERS          = {"User-Agent": "64Squares Chess Fantasy League (setup)"}

sb = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])

# (pgn_name, canonical_name, country_iso2, fide_classical, seed, chess_com_username)
# pgn_name  = how Lichess writes the name in PGN headers ("Lastname, Firstname")
# seed      = FIDE ranking order entering the tournament
PLAYERS = [
    ("Caruana, Fabiano",   "Fabiano Caruana",   "US", 2805, 1, "FabianoCaruana"),
    ("Nakamura, Hikaru",   "Hikaru Nakamura",   "US", 2794, 2, "Hikaru"),
    ("Giri, Anish",        "Anish Giri",        "NL", 2775, 3, "AnishGiri"),
    ("Wei, Yi",            "Wei Yi",            "CN", 2756, 4, "WeiYigo"),
    ("Praggnanandhaa R",   "R Praggnanandhaa",  "IN", 2747, 5, "RPraggnanandhaa"),
    ("Esipenko, Andrey",   "Andrey Esipenko",   None, 2747, 6, "AndreyEsipenko1"),
    ("Sindarov, Javokhir", "Javokhir Sindarov", "UZ", 2740, 7, "SindarovJavokhir"),
    ("Bluebaum, Matthias", "Matthias Bluebaum", "DE", 2692, 8, "MBluebaum"),
]


# ── Helpers ──────────────────────────────────────────────────────────────────

def slugify(name: str) -> str:
    name = name.lower().strip()
    name = re.sub(r"[^\w\s-]", "", name)
    return re.sub(r"[-\s]+", "-", name)


def _name_variants(name: str) -> list[str]:
    """Return lower-case variants for 'Firstname Lastname' and 'Lastname, Firstname'."""
    name = name.strip()
    variants = [name.lower()]
    if "," in name:
        parts = [p.strip() for p in name.split(",", 1)]
        variants.append(f"{parts[1]} {parts[0]}".lower())
    else:
        parts = name.split()
        if len(parts) >= 2:
            variants.append(f"{parts[-1]}, {' '.join(parts[:-1])}".lower())
    return variants


def result_from_pgn(tag: str) -> str | None:
    return {"1-0": "1-0", "0-1": "0-1", "1/2-1/2": "1/2-1/2"}.get(tag)


# ── Player resolution ─────────────────────────────────────────────────────────

def find_or_create_player(canonical_name: str, country: str | None,
                          fide_classical: int, chess_com_username: str | None,
                          dry_run: bool) -> str:
    """Search DB for the player by any name variant; create a minimal record if missing."""
    # Search by any word in the name to be robust
    first_word = canonical_name.split()[0]
    rows = (sb.table("players")
            .select("id,name")
            .ilike("name", f"%{first_word}%")
            .execute().data)

    canonical_lower = canonical_name.lower()
    for row in rows:
        if any(v == row["name"].lower() for v in _name_variants(canonical_name)):
            print(f"  ✓ Found: {row['name']} ({row['id']})")
            # Update chess_com_username even for existing players
            if chess_com_username and not dry_run:
                sb.table("players").update({"chess_com_username": chess_com_username}).eq("id", row["id"]).execute()
            return row["id"]

    # Not found — create minimal player row
    player_id = slugify(canonical_name)
    print(f"  + Creating: {canonical_name} ({player_id})")
    if not dry_run:
        sb.table("players").upsert({
            "id":               player_id,
            "name":             canonical_name,
            "title":            "GM",
            "country":          country,
            "fide_classical":   fide_classical,
            "chess_com_username": chess_com_username,
        }, on_conflict="id").execute()
    return player_id


# ── Lichess API ───────────────────────────────────────────────────────────────

def get_broadcast_rounds(broadcast_id: str) -> list[dict]:
    r = requests.get(f"{LICHESS_BASE}/broadcast/{broadcast_id}",
                     headers=REQ_HEADERS, timeout=20)
    r.raise_for_status()
    data = r.json()
    return data.get("rounds", [])


def get_round_pgn(lichess_round_id: str) -> str:
    r = requests.get(f"{LICHESS_BASE}/broadcast/round/{lichess_round_id}.pgn",
                     headers={**REQ_HEADERS, "Accept": "application/x-chess-pgn"}, timeout=30)
    r.raise_for_status()
    return r.text


# ── PGN parsing ───────────────────────────────────────────────────────────────

HEADER_RE = re.compile(r'\[(\w+)\s+"([^"]*)"\]')


def parse_pgn_games(pgn_text: str) -> list[dict]:
    games: list[dict] = []
    cur_headers: dict[str, str] = {}
    moves_lines: list[str] = []
    in_moves = False

    for line in pgn_text.splitlines():
        line = line.strip()
        if not line:
            if in_moves and moves_lines:
                games.append({"headers": cur_headers, "moves": " ".join(moves_lines)})
                cur_headers, moves_lines, in_moves = {}, [], False
            continue
        m = HEADER_RE.match(line)
        if m:
            in_moves = False
            cur_headers[m.group(1)] = m.group(2)
        else:
            in_moves = True
            moves_lines.append(line)

    if cur_headers and moves_lines:
        games.append({"headers": cur_headers, "moves": " ".join(moves_lines)})
    return games


# ── Main ──────────────────────────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(description="Seed FIDE Candidates 2026 into Supabase")
    parser.add_argument("--dry-run", action="store_true",
                        help="Preview all actions without writing to Supabase")
    args = parser.parse_args()
    dry = args.dry_run

    if dry:
        print("🔍  DRY-RUN mode — no writes to Supabase\n")

    # ── 1. Update tournament ──────────────────────────────────────────────────
    print(f"1. Updating tournament '{TOURNAMENT_ID}'")
    if not dry:
        sb.table("tournaments").update({
            "status":                "live",
            "current_round":         CURRENT_ROUND,
            "lichess_broadcast_id":  LICHESS_BROADCAST_ID,
        }).eq("id", TOURNAMENT_ID).execute()
    print(f"   status=live  current_round={CURRENT_ROUND}  broadcast={LICHESS_BROADCAST_ID}")

    # ── 2. Resolve players ────────────────────────────────────────────────────
    print(f"\n2. Resolving {len(PLAYERS)} players")
    player_id_map: dict[str, str] = {}  # pgn_name -> player_id in DB
    for pgn_name, canonical, country, rating, _seed, chess_com_username in PLAYERS:
        pid = find_or_create_player(canonical, country, rating, chess_com_username, dry)
        player_id_map[pgn_name] = pid

    # ── 3. Link players to tournament ─────────────────────────────────────────
    print(f"\n3. Linking players to '{TOURNAMENT_ID}'")
    for pgn_name, canonical, _country, _rating, seed, _cc in PLAYERS:
        pid = player_id_map[pgn_name]
        if not dry:
            sb.table("tournament_players").upsert({
                "tournament_id": TOURNAMENT_ID,
                "player_id":     pid,
                "seed":          seed,
            }, on_conflict="tournament_id,player_id").execute()
        print(f"   #{seed}  {canonical}  ({pid})")

    # Build full player lookup index for game syncing
    player_index: dict[str, str] = {}
    for pgn_name, canonical, _country, _rating, _seed, _cc in PLAYERS:
        pid = player_id_map[pgn_name]
        for v in _name_variants(pgn_name):
            player_index[v] = pid
        for v in _name_variants(canonical):
            player_index[v] = pid

    # ── 4. Fetch rounds from Lichess and sync games ───────────────────────────
    print(f"\n4. Fetching broadcast rounds from Lichess (id={LICHESS_BROADCAST_ID})")
    try:
        rounds = get_broadcast_rounds(LICHESS_BROADCAST_ID)
        print(f"   {len(rounds)} rounds returned by Lichess")
    except requests.HTTPError as e:
        print(f"   ✗ Could not fetch rounds: {e}", file=sys.stderr)
        sys.exit(1)

    total_games = 0
    for idx, round_info in enumerate(rounds, 1):
        lichess_rid  = round_info.get("id", f"unknown-r{idx}")
        finished     = round_info.get("finished", False)
        started      = round_info.get("started", False)
        status       = "completed" if finished else ("live" if started else "upcoming")
        round_db_id  = f"{TOURNAMENT_ID}-r{idx}"

        print(f"\n   Round {idx}  [{lichess_rid}]  status={status}")

        # Upsert the round record
        if not dry:
            sb.table("rounds").upsert({
                "id":               round_db_id,
                "tournament_id":    TOURNAMENT_ID,
                "round_number":     idx,
                "lichess_round_id": lichess_rid,
                "status":           status,
            }, on_conflict="id").execute()

        if status == "upcoming":
            print("   ⏭  Skipping (not started yet)")
            continue

        # Fetch PGN
        try:
            pgn_text = get_round_pgn(lichess_rid)
            time.sleep(0.4)          # be polite to Lichess rate limits
        except requests.HTTPError as e:
            print(f"   ⚠️  Could not fetch PGN: {e}", file=sys.stderr)
            continue

        games = parse_pgn_games(pgn_text)
        print(f"   {len(games)} games parsed")

        rows = []
        for g in games:
            h         = g["headers"]
            white_pgn = h.get("White", "")
            black_pgn = h.get("Black", "")

            white_id = next(
                (player_index.get(v) for v in _name_variants(white_pgn) if player_index.get(v)),
                None,
            )
            black_id = next(
                (player_index.get(v) for v in _name_variants(black_pgn) if player_index.get(v)),
                None,
            )

            if not white_id or not black_id:
                print(f"   ⚠️  Unmapped: '{white_pgn}' vs '{black_pgn}'", file=sys.stderr)
                continue

            result = result_from_pgn(h.get("Result", "*"))
            rows.append({
                "id":              f"{round_db_id}_{white_id}_{black_id}",
                "round_id":        round_db_id,
                "white_player_id": white_id,
                "black_player_id": black_id,
                "result":          result,
                "pgn":             g["moves"],
            })

        if dry:
            for row in rows:
                print(f"   [DRY-RUN] {row['id']}  result={row['result']}")
        elif rows:
            sb.table("games").upsert(rows, on_conflict="id").execute()

        total_games += len(rows)

    # ── Summary ───────────────────────────────────────────────────────────────
    print(f"\n{'[DRY-RUN] ' if dry else ''}Done.  {total_games} games synced.")
    print(f"\nTo keep data fresh after each round:")
    print(f"  python scripts/sync_broadcast.py {LICHESS_BROADCAST_ID} {TOURNAMENT_ID} --current-round-only")


if __name__ == "__main__":
    main()
