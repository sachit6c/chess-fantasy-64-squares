#!/usr/bin/env python3
"""
scripts/add_tournament.py
Interactive CLI to register a new tournament and its player roster in Supabase.

Usage (interactive):
    python scripts/add_tournament.py

Usage (with flags — skip interactive prompts):
    python scripts/add_tournament.py \
        --id candidates-2024 \
        --name "FIDE Candidates 2024" \
        --category candidates \
        --year 2024 \
        --type round-robin \
        --rounds 14 \
        --start 2024-04-03 \
        --end 2024-04-26 \
        --location "Toronto, Canada" \
        --broadcast nMeYzNmA \
        --players magnus-carlsen hikaru-nakamura

Requirements:
    pip install supabase python-dotenv
"""

import argparse
import os
import re
import sys
from dotenv import load_dotenv
from supabase import create_client, Client

load_dotenv()

SUPABASE_URL     = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"]

supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE)


# ── Helpers ───────────────────────────────────────────────────────────────────

def prompt(message: str, default: str = "") -> str:
    suffix = f" [{default}]" if default else ""
    value = input(f"{message}{suffix}: ").strip()
    return value if value else default


def prompt_int(message: str, default: int = 0) -> int:
    while True:
        raw = prompt(message, str(default))
        try:
            return int(raw)
        except ValueError:
            print("  Please enter a number.")


def slugify(text: str) -> str:
    text = text.lower().strip()
    text = re.sub(r"[^\w\s-]", "", text)
    return re.sub(r"[-\s]+", "-", text)


def choose(message: str, options: list[str], default: str = "") -> str:
    opts_str = " / ".join(options)
    while True:
        val = prompt(f"{message} ({opts_str})", default)
        if val in options:
            return val
        print(f"  Please choose one of: {opts_str}")


def search_players(query: str) -> list[dict]:
    """Search for players by name fragment (case-insensitive)."""
    rows = (supabase.table("players")
            .select("id,name,title,fide_classical,country")
            .ilike("name", f"%{query}%")
            .limit(20)
            .execute().data)
    return rows


def select_players_interactive() -> list[str]:
    """Interactively search for and select players for the tournament roster."""
    selected_ids: list[str] = []
    selected_names: list[str] = []

    print("\n  Search for players by name. Empty search finishes selection.")
    while True:
        query = input("  Search player name (or press Enter to finish): ").strip()
        if not query:
            break

        results = search_players(query)
        if not results:
            print("  No players found. Try again.")
            continue

        print("  Results:")
        for i, p in enumerate(results, 1):
            print(f"    {i}. {p['name']} ({p.get('title','')}) "
                  f"[{p.get('fide_classical','?')}] – id: {p['id']}")

        choice = input("  Enter number(s) to add (comma-separated, or 0 to skip): ").strip()
        if choice == "0" or not choice:
            continue

        for part in choice.split(","):
            try:
                idx = int(part.strip()) - 1
                if 0 <= idx < len(results):
                    pid = results[idx]["id"]
                    if pid not in selected_ids:
                        selected_ids.append(pid)
                        selected_names.append(results[idx]["name"])
                        print(f"    ✓ Added {results[idx]['name']}")
            except ValueError:
                pass

    print(f"\n  Selected {len(selected_ids)} players:")
    for name in selected_names:
        print(f"    • {name}")

    return selected_ids


# ── Main ─────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Add a tournament to Supabase")
    parser.add_argument("--id",        help="Tournament id slug (auto-generated if omitted)")
    parser.add_argument("--name",      help="Full tournament name")
    parser.add_argument("--category",  choices=["world-championship","candidates","gct","other"])
    parser.add_argument("--year",      type=int)
    parser.add_argument("--type",      choices=["round-robin","swiss","knockout","other"],
                        dest="ttype")
    parser.add_argument("--rounds",    type=int, help="Total number of rounds")
    parser.add_argument("--start",     help="Start date YYYY-MM-DD")
    parser.add_argument("--end",       help="End date YYYY-MM-DD")
    parser.add_argument("--location",  help="Location string")
    parser.add_argument("--broadcast", help="Lichess broadcast id")
    parser.add_argument("--players",   nargs="+", help="Player id slugs to add")
    parser.add_argument("--status",    default="upcoming",
                        choices=["upcoming","live","completed"])
    args = parser.parse_args()

    # ── Gather info ──────────────────────────────────────────────────────────
    name      = args.name     or prompt("Tournament name")
    category  = args.category or choose("Category",
                                        ["world-championship","candidates","gct","other"])
    year      = args.year     or prompt_int("Year")
    ttype     = args.ttype    or choose("Type",
                                        ["round-robin","swiss","knockout","other"],
                                        "round-robin")
    rounds    = args.rounds   or prompt_int("Total rounds", 14)
    start     = args.start    or prompt("Start date (YYYY-MM-DD)")
    end       = args.end      or prompt("End date  (YYYY-MM-DD)")
    location  = args.location or prompt("Location (optional)")
    broadcast = args.broadcast or prompt("Lichess broadcast id (optional)")
    status    = args.status

    auto_id = slugify(f"{name}-{year}")
    tid     = args.id or prompt("Tournament id (slug)", auto_id)

    tournament_row = {
        "id":                 tid,
        "name":               name,
        "category":           category,
        "year":               year,
        "type":               ttype,
        "total_rounds":       rounds,
        "status":             status,
        "start_date":         start   or None,
        "end_date":           end     or None,
        "location":           location or None,
        "lichess_broadcast_id": broadcast or None,
        "current_round":      0,
    }

    print(f"\n📋  Tournament record:")
    for k, v in tournament_row.items():
        print(f"   {k:<26} {v}")

    # ── Select players ───────────────────────────────────────────────────────
    if args.players:
        player_ids = args.players
        print(f"\nUsing {len(player_ids)} players from --players flag")
    else:
        player_ids = select_players_interactive()

    # ── Confirm ──────────────────────────────────────────────────────────────
    confirm = input(f"\nCreate tournament '{name}' with {len(player_ids)} players? [Y/n] ").strip().lower()
    if confirm == "n":
        print("Aborted.")
        sys.exit(0)

    # ── Write to Supabase ────────────────────────────────────────────────────
    result = supabase.table("tournaments").upsert(tournament_row, on_conflict="id").execute()
    print(f"✅  Tournament upserted: {tid}")

    if player_ids:
        tp_rows = [
            {"tournament_id": tid, "player_id": pid, "seed": i + 1}
            for i, pid in enumerate(player_ids)
        ]
        supabase.table("tournament_players").upsert(
            tp_rows, on_conflict="tournament_id,player_id"
        ).execute()
        print(f"✅  Added {len(tp_rows)} players to tournament")

    print(f"\n🏁  Done. Tournament id: {tid}")
    print(f"    Next: run sync_broadcast.py to pull PGN data from Lichess.")


if __name__ == "__main__":
    main()
