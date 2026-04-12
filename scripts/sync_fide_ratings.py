#!/usr/bin/env python3
"""
scripts/sync_fide_ratings.py
Download the FIDE monthly ratings TXT file and update ratings in Supabase.

FIDE standard-rating list:
    https://ratings.fide.com/download/players_list.zip (fixed-width TXT)

The fixed-width format (verified 2024):
    Cols 1-15   : Name
    Cols 16-17  : Title (GM / IM / FM / WGM etc.) — may be blank for untitled
    Col  18     : Women's title flag
    Cols 19-23  : Federation (ISO country)
    Cols 24-31  : Rating (classical)
    Cols 32-38  : Games played
    Cols 39-44  : Born year
    Col  45     : Active flag ('a' = active)
    ...
    (Actual column positions may shift slightly across editions; this script
     reads the header line to auto-detect column offsets.)

Usage:
    python scripts/sync_fide_ratings.py
    python scripts/sync_fide_ratings.py --url <alternative_zip_url>
    python scripts/sync_fide_ratings.py --file players_list.txt   # if already downloaded

Requirements:
    pip install requests supabase python-dotenv tqdm
"""

import argparse
import io
import os
import re
import sys
import unicodedata
import zipfile
from dotenv import load_dotenv
import requests
from supabase import create_client, Client

load_dotenv()

SUPABASE_URL     = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
FIDE_ZIP_URL     = "https://ratings.fide.com/download/players_list.zip"

supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE)

MIN_RATING_FOR_AUTO_INSERT = 2700  # mirror 2700chess threshold


def slugify(name: str) -> str:
    """Convert 'Magnus Carlsen' → 'magnus-carlsen'"""
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    name = re.sub(r"[^\w\s-]", "", name).strip().lower()
    return re.sub(r"[-\s]+", "-", name)


def download_fide_txt(url: str) -> str:
    print(f"⬇️   Downloading FIDE list from {url}…")
    r = requests.get(url, timeout=120)
    r.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        # The zip usually contains a single .txt file
        txt_name = next(n for n in z.namelist() if n.endswith(".txt"))
        print(f"   Extracting {txt_name}…")
        return z.read(txt_name).decode("latin-1")


def parse_fide_line(line: str, offsets: dict) -> dict | None:
    """Parse one data line using detected column offsets."""
    try:
        fide_id = line[offsets["id_start"]:offsets["id_end"]].strip()
        name    = line[offsets["name_start"]:offsets["name_end"]].strip()
        title   = line[offsets["title_start"]:offsets["title_end"]].strip() or None
        country = line[offsets["fed_start"]:offsets["fed_end"]].strip() or None
        rating_str = line[offsets["rating_start"]:offsets["rating_end"]].strip()
        born_str   = line[offsets["born_start"]:offsets["born_end"]].strip()
        flag       = line[offsets["flag_start"]:offsets["flag_end"]].strip().lower()

        if not fide_id or not fide_id.isdigit():
            return None
        if not name:
            return None

        rating = int(rating_str) if rating_str.isdigit() else None
        born   = int(born_str)   if born_str.isdigit()   else None
        active = (flag == "a")

        return {
            "fide_id":       fide_id,
            "name":          name,
            "title":         title,
            "country":       country,
            "fide_classical": rating,
            "birth_year":    born,
            "_active":       active,
        }
    except (IndexError, ValueError):
        return None


def detect_offsets(header: str) -> dict:
    """
    Detect column positions from the FIDE header line.
    Fall back to hardcoded defaults if header format is unrecognised.
    """
    # Typical FIDE header (approx):
    # "ID_NUMBER   Name                   Title  Country   Rtg  Gms  Birthday  Flag"
    h = header.lower()

    def col(keyword: str, length: int) -> tuple[int, int]:
        idx = h.find(keyword)
        return (idx, idx + length) if idx != -1 else (-1, -1)

    id_start, id_end       = col("id_number", 10)
    name_start, name_end   = col("name", 24)
    title_start, title_end = col("title", 6)
    fed_start, fed_end     = col("country", 4)
    rating_start, rating_end = col("rtg", 5)
    born_start, born_end   = col("birthday", 5)
    flag_start, flag_end   = col("flag", 1)

    # Hardcoded fallback (FIDE 2024-01 standard layout)
    if id_start == -1:
        return dict(
            id_start=0,   id_end=15,
            name_start=15, name_end=76,
            title_start=76, title_end=82,
            fed_start=82, fed_end=85,
            rating_start=85, rating_end=90,
            born_start=93, born_end=97,
            flag_start=97, flag_end=98,
        )

    return dict(
        id_start=id_start,   id_end=id_end,
        name_start=name_start, name_end=name_end,
        title_start=title_start, title_end=title_end,
        fed_start=fed_start, fed_end=fed_end,
        rating_start=rating_start, rating_end=rating_end,
        born_start=born_start, born_end=born_end,
        flag_start=flag_start, flag_end=flag_end,
    )


def main():
    parser = argparse.ArgumentParser(description="Sync FIDE ratings → Supabase")
    parser.add_argument("--url",  default=FIDE_ZIP_URL, help="FIDE zip download URL")
    parser.add_argument("--file", default=None, help="Use local .txt file instead of downloading")
    parser.add_argument("--batch", type=int, default=500, help="Upsert batch size (default 500)")
    parser.add_argument("--active-only", action="store_true",
                        help="Only process active players (flag='a')")
    parser.add_argument("--min-rating", type=int, default=MIN_RATING_FOR_AUTO_INSERT,
                        help=f"Auto-insert new players with classical rating >= this value (default {MIN_RATING_FOR_AUTO_INSERT}). Set to 0 to disable auto-insert.")
    args = parser.parse_args()

    # ── Load raw text ────────────────────────────────────────────────────────
    if args.file:
        print(f"📂  Reading local file: {args.file}")
        with open(args.file, encoding="latin-1") as f:
            raw = f.read()
    else:
        raw = download_fide_txt(args.url)

    lines = raw.splitlines()
    print(f"   {len(lines):,} lines in file")

    # First line is the header
    header  = lines[0]
    offsets = detect_offsets(header)
    print(f"   Column offsets detected: {offsets}")

    # ── Parse ────────────────────────────────────────────────────────────────
    print("🔍  Parsing players…")
    players: list[dict] = []
    skipped = 0

    for line in lines[1:]:
        if not line.strip():
            continue
        parsed = parse_fide_line(line, offsets)
        if parsed is None:
            skipped += 1
            continue
        if args.active_only and not parsed["_active"]:
            continue
        parsed.pop("_active")
        players.append(parsed)

    print(f"   Parsed {len(players):,} players (skipped {skipped:,} malformed lines)")

    # ── Now: only update records that already exist in Supabase (by fide_id) ─
    print("📥  Fetching existing player fide_ids from Supabase…")
    existing = supabase.table("players").select("id,fide_id").execute()
    existing_fide_ids = {row["fide_id"]: row["id"] for row in existing.data if row.get("fide_id")}
    print(f"   {len(existing_fide_ids):,} players already in Supabase with a fide_id")

    # Build update rows for players we already know
    update_rows = []
    for p in players:
        if p["fide_id"] in existing_fide_ids:
            update_rows.append({
                "id":             existing_fide_ids[p["fide_id"]],
                "fide_classical": p["fide_classical"],
                "title":          p["title"],
                "country":        p["country"],
                "birth_year":     p.get("birth_year"),
            })

    print(f"   {len(update_rows):,} rows to update")

    # ── Upsert in batches ────────────────────────────────────────────────────
    for i in range(0, len(update_rows), args.batch):
        batch = update_rows[i:i + args.batch]
        supabase.table("players").upsert(batch, on_conflict="id").execute()
        end = min(i + args.batch, len(update_rows))
        print(f"  ✓  Upserted rows {i+1}–{end}")

    print(f"\n🏁  Done. Updated {len(update_rows)} player ratings.")

    # ── Auto-insert new 2700+ players not yet in Supabase ───────────────────
    if args.min_rating > 0:
        print(f"\n🆕  Checking for new players rated {args.min_rating}+ not yet in Supabase…")

        # Collect fide_ids already in the DB (some players may already be there)
        all_existing_fide_ids = set(existing_fide_ids.keys())
        # Also collect slugified names to avoid overwriting manually-added entries
        existing_names = supabase.table("players").select("id").execute()
        existing_slugs = {row["id"] for row in existing_names.data}

        insert_rows = []
        for p in players:
            rating = p.get("fide_classical") or 0
            if rating < args.min_rating:
                continue
            if p["fide_id"] in all_existing_fide_ids:
                continue  # already handled by update above
            # Build a stable slug from the FIDE name
            slug = slugify(p["name"])
            if slug in existing_slugs:
                continue  # name collision — don't overwrite
            insert_rows.append({
                "id":             slug,
                "name":           p["name"],
                "title":          p.get("title"),
                "country":        p.get("country"),
                "fide_id":        p["fide_id"],
                "fide_classical": p["fide_classical"],
                "birth_year":     p.get("birth_year"),
            })
            existing_slugs.add(slug)

        print(f"   {len(insert_rows)} new players to insert")
        for i in range(0, len(insert_rows), args.batch):
            batch = insert_rows[i:i + args.batch]
            supabase.table("players").upsert(batch, on_conflict="id").execute()
            end = min(i + args.batch, len(insert_rows))
            print(f"  ✓  Inserted rows {i+1}–{end}")

        print(f"\n🏁  Done. {len(update_rows)} updated, {len(insert_rows)} newly inserted.")


if __name__ == "__main__":
    main()
