#!/usr/bin/env python3
"""
scripts/sync_broadcast.py
Fetch a Lichess Broadcast and upsert game results into Supabase.

This is the server-side equivalent of lib/live-sync.js — intended for
scheduled jobs (cron) rather than browser polling.

Usage:
    # Sync a specific broadcast (all rounds)
    python scripts/sync_broadcast.py <lichess_broadcast_id> <supabase_tournament_id>

    # Dry-run: print what would be upserted without writing
    python scripts/sync_broadcast.py <broadcast_id> <tournament_id> --dry-run

    # Sync only the current (latest) round
    python scripts/sync_broadcast.py <broadcast_id> <tournament_id> --current-round-only

Example:
    python scripts/sync_broadcast.py nMeYzNmA candidates-2024

Requirements:
    pip install requests supabase python-dotenv chess
"""

import argparse
import os
import re
import sys
from datetime import datetime
from dotenv import load_dotenv
import requests

load_dotenv()

SUPABASE_URL     = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
LICHESS_BASE     = "https://lichess.org/api"
HEADERS          = {"Accept": "application/json"}

# Import supabase here so missing env vars give a clear error
from supabase import create_client, Client
supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE)


# ── Lichess API helpers ──────────────────────────────────────────────────────

def get_broadcast(broadcast_id: str) -> dict:
    r = requests.get(f"{LICHESS_BASE}/broadcast/{broadcast_id}", headers=HEADERS, timeout=15)
    r.raise_for_status()
    return r.json()


def get_broadcast_rounds(broadcast_id: str) -> list[dict]:
    """Fetch the broadcast tour then extract its rounds list."""
    r = requests.get(f"{LICHESS_BASE}/broadcast/{broadcast_id}",
                     headers=HEADERS, timeout=15)
    r.raise_for_status()
    return r.json().get("rounds", [])


def get_round_pgn(round_id: str) -> str:
    """Returns raw multi-game PGN text."""
    r = requests.get(f"{LICHESS_BASE}/broadcast/round/{round_id}.pgn",
                     headers={**HEADERS, "Accept": "application/x-chess-pgn"}, timeout=30)
    r.raise_for_status()
    return r.text


# ── PGN parsing helpers ──────────────────────────────────────────────────────

HEADER_RE = re.compile(r'\[(\w+)\s+"([^"]*)"\]')


def parse_pgn_games(pgn_text: str) -> list[dict]:
    """Split multi-game PGN string into list of {headers: dict, moves: str} dicts."""
    games = []
    current_headers: dict[str, str] = {}
    moves_lines: list[str] = []
    in_moves = False

    for line in pgn_text.splitlines():
        line = line.strip()
        if not line:
            if in_moves and moves_lines:
                games.append({"headers": current_headers, "moves": " ".join(moves_lines)})
                current_headers = {}
                moves_lines = []
                in_moves = False
            continue

        m = HEADER_RE.match(line)
        if m:
            in_moves = False
            current_headers[m.group(1)] = m.group(2)
        else:
            in_moves = True
            moves_lines.append(line)

    # Handle last game with no trailing blank line
    if current_headers and moves_lines:
        games.append({"headers": current_headers, "moves": " ".join(moves_lines)})

    return games


def result_from_pgn(result_tag: str) -> str | None:
    """Normalise PGN Result tag → '1-0' | '0-1' | '1/2-1/2' | None"""
    mapping = {"1-0": "1-0", "0-1": "0-1", "1/2-1/2": "1/2-1/2", "½-½": "1/2-1/2"}
    return mapping.get(result_tag)


def classify_round_status(round_info: dict) -> str:
    # The broadcast API returns flat dicts: {id, name, finished, started, startsAt, ...}
    finished = round_info.get("finished") or False
    started  = round_info.get("started")  or False
    if finished:
        return "completed"
    if started:
        return "live"
    return "upcoming"


def _name_variants(name: str) -> list[str]:
    """
    Return all lower-case lookup variants for a name so that both
    'Firstname Lastname' (DB canonical) and 'Lastname, Firstname' (FIDE PGN)
    map to the same player.
    """
    name = name.strip()
    variants = [name.lower()]
    if "," in name:
        # 'Lastname, Firstname' -> 'Firstname Lastname'
        parts = [p.strip() for p in name.split(",", 1)]
        variants.append(f"{parts[1]} {parts[0]}".lower())
    else:
        # 'Firstname Lastname' -> 'Lastname, Firstname'
        parts = name.split()
        if len(parts) >= 2:
            variants.append(f"{parts[-1]}, {' '.join(parts[:-1])}".lower())
    return variants


# ── Supabase helpers ─────────────────────────────────────────────────────────

def get_tournament_players(tournament_id: str) -> dict[str, str]:
    """
    Returns a lookup dict mapping every name/username variant -> player_id.
    Handles both 'Firstname Lastname' and 'Lastname, Firstname' (FIDE PGN format).
    """
    rows = (supabase.table("tournament_players")
            .select("player_id, players(lichess_username, name, chess_com_username)")
            .eq("tournament_id", tournament_id)
            .execute().data)

    index: dict[str, str] = {}
    for row in rows:
        p = row.get("players") or {}
        pid = row["player_id"]
        for field in ("lichess_username", "chess_com_username"):
            val = p.get(field)
            if val:
                index[val.lower()] = pid
        name = p.get("name")
        if name:
            for variant in _name_variants(name):
                index[variant] = pid
    return index


def ensure_round(tournament_id: str, round_number: int,
                 lichess_round_id: str, status: str) -> str:
    """Upsert a round row and return its id."""
    round_id = f"{tournament_id}-r{round_number}"
    supabase.table("rounds").upsert({
        "id":              round_id,
        "tournament_id":   tournament_id,
        "round_number":    round_number,
        "lichess_round_id": lichess_round_id,
        "status":          status,
    }, on_conflict="id").execute()
    return round_id


def upsert_games(round_id: str, games: list[dict], player_index: dict[str, str],
                 dry_run: bool = False) -> int:
    rows = []
    for g in games:
        h    = g["headers"]
        white_pgn = h.get("White", "")
        black_pgn = h.get("Black", "")

        # Try every name variant (handles 'Lastname, Firstname' FIDE PGN format)
        white_id = next(
            (player_index.get(v) for v in _name_variants(white_pgn) if player_index.get(v)),
            None
        )
        black_id = next(
            (player_index.get(v) for v in _name_variants(black_pgn) if player_index.get(v)),
            None
        )

        if not white_id or not black_id:
            print(f"    ⚠️  Could not map players: '{white_pgn}' vs '{black_pgn}'",
                  file=sys.stderr)
            continue

        result = result_from_pgn(h.get("Result", "*"))
        game_id = f"{round_id}_{white_id}_{black_id}"

        rows.append({
            "id":              game_id,
            "round_id":        round_id,
            "white_player_id": white_id,
            "black_player_id": black_id,
            "result":          result,
            "pgn":             g["moves"],
        })

    if dry_run:
        for row in rows:
            print(f"    [DRY-RUN] game {row['id']} result={row['result']}")
        return len(rows)

    if rows:
        supabase.table("games").upsert(rows, on_conflict="id").execute()
    return len(rows)


# ── Main ─────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Sync Lichess Broadcast → Supabase")
    parser.add_argument("broadcast_id",   help="Lichess broadcast slug/id  e.g. nMeYzNmA")
    parser.add_argument("tournament_id",  help="Supabase tournament id  e.g. candidates-2024")
    parser.add_argument("--current-round-only", action="store_true",
                        help="Only sync the most recent round")
    parser.add_argument("--dry-run", action="store_true",
                        help="Parse & print without writing to Supabase")
    args = parser.parse_args()

    print(f"🔗  Broadcast: {args.broadcast_id}  →  Tournament: {args.tournament_id}")

    rounds = get_broadcast_rounds(args.broadcast_id)
    print(f"   {len(rounds)} round(s) found in broadcast")

    if args.current_round_only:
        # Find the latest started-but-not-finished round, or the last one
        active = [r for r in rounds if r.get("started") and not r.get("finished")]
        rounds = [active[-1]] if active else [rounds[-1]]
        print(f"   Syncing only round {rounds[0].get('name', '?')}")

    player_index = get_tournament_players(args.tournament_id)
    print(f"   Player index: {len(player_index)} lookup keys")

    total_games = 0
    for idx, round_info in enumerate(rounds, 1):
        lichess_round_id = round_info.get("id", f"r{idx}")
        status = classify_round_status(round_info)
        round_number = idx  # rounds list is ordered

        print(f"\n  🎯  Round {round_number} [{lichess_round_id}] status={status}")

        if not args.dry_run:
            round_id = ensure_round(args.tournament_id, round_number,
                                    lichess_round_id, status)
        else:
            round_id = f"{args.tournament_id}-r{round_number}"

        if status == "upcoming":
            print("     Skipping (not started)")
            continue

        try:
            pgn_text = get_round_pgn(lichess_round_id)
        except requests.HTTPError as e:
            print(f"     ⚠️  Could not fetch PGN: {e}", file=sys.stderr)
            continue

        games = parse_pgn_games(pgn_text)
        print(f"     {len(games)} games in PGN")

        n = upsert_games(round_id, games, player_index, dry_run=args.dry_run)
        total_games += n
        print(f"     {'Would upsert' if args.dry_run else 'Upserted'} {n} games")

    # Update tournament status based on rounds
    if not args.dry_run:
        statuses = [classify_round_status(r) for r in rounds]
        if all(s == "completed" for s in statuses):
            t_status = "completed"
        elif any(s == "live" for s in statuses):
            t_status = "live"
        else:
            t_status = "upcoming"

        current_round = sum(1 for r in rounds
                            if r.get("round", {}).get("started"))
        supabase.table("tournaments").update({
            "status":        t_status,
            "current_round": current_round,
        }).eq("id", args.tournament_id).execute()
        print(f"\n   Tournament status updated → {t_status} (round {current_round})")

    print(f"\n🏁  Done. Total games synced: {total_games}")


if __name__ == "__main__":
    main()
