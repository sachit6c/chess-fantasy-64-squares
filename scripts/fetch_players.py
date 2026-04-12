#!/usr/bin/env python3
"""
scripts/fetch_players.py
Fetch titled GMs (and optionally other titles) from the Chess.com Public API
and upsert them into the Supabase players table.

Usage:
    python scripts/fetch_players.py --title GM
    python scripts/fetch_players.py --title GM --title IM --limit 50

Requirements:
    pip install requests supabase python-dotenv
"""

import argparse
import os
import time
import unicodedata
import re
import sys
from dotenv import load_dotenv
import requests
from supabase import create_client, Client

load_dotenv()  # reads .env if present

SUPABASE_URL     = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"]  # service role — never expose in client
CHESS_COM_BASE   = "https://api.chess.com/pub"
HEADERS          = {"User-Agent": "64Squares Chess Fantasy League (setup script)"}

supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE)


def slugify(name: str) -> str:
    """Convert 'Magnus Carlsen' → 'magnus-carlsen'"""
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    name = re.sub(r"[^\w\s-]", "", name).strip().lower()
    return re.sub(r"[-\s]+", "-", name)


def get_titled_players(title: str) -> list[str]:
    url = f"{CHESS_COM_BASE}/titled/{title}"
    r = requests.get(url, headers=HEADERS, timeout=15)
    r.raise_for_status()
    return r.json().get("players", [])


def get_player_profile(username: str) -> dict | None:
    url = f"{CHESS_COM_BASE}/player/{username.lower()}"
    try:
        r = requests.get(url, headers=HEADERS, timeout=10)
        if r.status_code == 404:
            return None
        r.raise_for_status()
        return r.json()
    except Exception as e:
        print(f"  ⚠️  Error fetching {username}: {e}", file=sys.stderr)
        return None


def get_player_stats(username: str) -> dict | None:
    url = f"{CHESS_COM_BASE}/player/{username.lower()}/stats"
    try:
        r = requests.get(url, headers=HEADERS, timeout=10)
        if r.status_code == 404:
            return None
        r.raise_for_status()
        return r.json()
    except Exception as e:
        print(f"  ⚠️  Error fetching stats {username}: {e}", file=sys.stderr)
        return None


def build_player_row(profile: dict, stats: dict | None, title: str) -> dict:
    country_url   = profile.get("country", "")
    country_code  = country_url.split("/")[-1] if country_url else None
    username_lower = profile.get("username", "").lower()

    rapid_rating = None
    blitz_rating = None

    if stats:
        rapid = stats.get("chess_rapid", {}).get("last", {})
        blitz = stats.get("chess_blitz", {}).get("last", {})
        # Note: chess_rapid and chess_blitz are Chess.com online ratings, stored
        # in fide_rapid/fide_blitz as a best-effort approximation until
        # sync_fide_ratings.py overwrites them with real FIDE values.
        rapid_rating = rapid.get("rating")
        blitz_rating = blitz.get("rating")

    name = profile.get("name") or profile.get("username", "Unknown")

    # Chess.com returns the player's FIDE ID in the "fide" field of the profile.
    fide_id_raw = profile.get("fide")
    fide_id = str(fide_id_raw) if fide_id_raw else None

    return {
        "id":                slugify(name),
        "name":              name,
        "title":             title,
        "chess_com_username": username_lower,
        "lichess_username":  None,       # fill manually or via sync_lichess.py
        "fide_id":           fide_id,    # used by sync_fide_ratings.py to update classical
        "fide_classical":    None,       # populated by sync_fide_ratings.py from FIDE data
        "fide_rapid":        rapid_rating,
        "fide_blitz":        blitz_rating,
        "avatar_url":        profile.get("avatar"),
        "country":           country_code,
    }


def main():
    parser = argparse.ArgumentParser(description="Fetch titled players from Chess.com → Supabase")
    parser.add_argument("--title",  action="append", default=["GM"], dest="titles",
                        help="Title(s) to fetch: GM·IM·FM·WGM·... (repeatable)")
    parser.add_argument("--limit",  type=int, default=None,
                        help="Max players per title (default: all)")
    parser.add_argument("--delay",  type=float, default=0.3,
                        help="Seconds between Chess.com requests (default: 0.3)")
    args = parser.parse_args()

    total_upserted = 0

    for title in args.titles:
        print(f"\n📋  Fetching {title} players from Chess.com…")
        usernames = get_titled_players(title)
        if args.limit:
            usernames = usernames[:args.limit]
        print(f"   Found {len(usernames)} usernames")

        rows = []
        for i, username in enumerate(usernames, 1):
            print(f"  [{i}/{len(usernames)}] {username}", end="", flush=True)
            profile = get_player_profile(username)
            if not profile:
                print(" — skip (not found)")
                continue
            stats = get_player_stats(username)
            row = build_player_row(profile, stats, title)
            rows.append(row)
            print(f" → {row['name']} ({row['fide_classical'] or '?'})")
            time.sleep(args.delay)

        if rows:
            # Deduplicate by id — keep the first occurrence (highest rated)
            seen: dict[str, dict] = {}
            for row in rows:
                if row["id"] not in seen:
                    seen[row["id"]] = row
            unique_rows = list(seen.values())
            result = supabase.table("players").upsert(unique_rows, on_conflict="id").execute()
            print(f"  ✅  Upserted {len(unique_rows)} {title} players ({len(rows)-len(unique_rows)} duplicates skipped)")
            total_upserted += len(rows)

    print(f"\n🏁  Done. Total upserted: {total_upserted}")


if __name__ == "__main__":
    main()
