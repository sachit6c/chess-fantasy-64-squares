#!/usr/bin/env python3
"""
scripts/seed_top2700.py
Download the FIDE April 2026 combined rating list (XML) and upsert all players
with a classical rating >= THRESHOLD into Supabase.

This populates the full 2700chess-style player pool — not just tournament participants.

Usage:
    python scripts/seed_top2700.py
    python scripts/seed_top2700.py --threshold 2650 --dry-run

Requirements:
    pip install requests supabase python-dotenv
"""

import argparse
import io
import os
import re
import sys
import time
import unicodedata
import zipfile
import xml.etree.ElementTree as ET

import requests
from dotenv import load_dotenv

load_dotenv()

# ── Config ────────────────────────────────────────────────────────────────────

# Combined list (STD + RPD + BLZ) XML — April 2026
# Falls back gracefully if rapid/blitz elements are absent.
FIDE_ZIP_URL = "https://ratings.fide.com/download/players_list_xml.zip"
REQ_HEADERS  = {"User-Agent": "64Squares Chess Fantasy League (seed script)"}

# ── FIDE federation → ISO 3166-1 alpha-2 ─────────────────────────────────────
# Covers all federations that realistically appear in the 2700+ list.
FIDE_TO_ISO2: dict[str, str] = {
    "USA": "US", "RUS": "RU", "NOR": "NO", "CHN": "CN",
    "IND": "IN", "ARM": "AM", "GEO": "GE", "HUN": "HU",
    "POL": "PL", "NED": "NL", "FRA": "FR", "GER": "DE",
    "ESP": "ES", "ITA": "IT", "UKR": "UA", "AZE": "AZ",
    "CZE": "CZ", "SVK": "SK", "BEL": "BE", "SRB": "RS",
    "CUB": "CU", "BUL": "BG", "ROM": "RO", "SLO": "SI",
    "CRO": "HR", "ISR": "IL", "UZB": "UZ", "KAZ": "KZ",
    "ENG": "GB", "SCO": "GB", "WAL": "GB", "IRI": "IR",
    "VIE": "VN", "PHI": "PH", "ARG": "AR", "BRA": "BR",
    "MEX": "MX", "PER": "PE", "VEN": "VE", "COL": "CO",
    "JPN": "JP", "KOR": "KR", "MGL": "MN", "TUR": "TR",
    "SUI": "CH", "AUT": "AT", "SWE": "SE", "DEN": "DK",
    "FIN": "FI", "ISL": "IS", "GRE": "GR", "POR": "PT",
    "LTU": "LT", "LAT": "LV", "EST": "EE", "BLR": "BY",
    "MDA": "MD", "CAN": "CA", "AUS": "AU", "NZL": "NZ",
    "RSA": "ZA", "EGY": "EG", "MAR": "MA", "TUN": "TN",
    "UAE": "AE", "KGZ": "KG", "TKM": "TM", "TJK": "TJ",
    "MKD": "MK", "MNE": "ME", "BIH": "BA", "ALB": "AL",
    "LUX": "LU", "AND": "AD", "CYP": "CY", "MLT": "MT",
    "SGP": "SG", "MAS": "MY", "INA": "ID", "BAH": "BS",
    "ECU": "EC", "PAR": "PY", "URU": "UY", "BOL": "BO",
    "CHI": "CL",
}

# FIDE title code → display abbreviation
TITLE_MAP: dict[str, str] = {
    "g":  "GM",  "wg": "WGM",
    "m":  "IM",  "wm": "WIM",
    "f":  "FM",  "wf": "WFM",
    "c":  "CM",  "wc": "WCM",
}

# ── Helpers ───────────────────────────────────────────────────────────────────

def slugify(name: str) -> str:
    """'Magnus Carlsen' → 'magnus-carlsen'"""
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    name = re.sub(r"[^\w\s-]", "", name).strip().lower()
    return re.sub(r"[-\s]+", "-", name)


def normalize_name(fide_name: str) -> str:
    """
    FIDE stores names as 'Lastname, Firstname' (or sometimes 'Firstname Lastname').
    Normalize to 'Firstname Lastname'.
    """
    fide_name = fide_name.strip()
    if "," in fide_name:
        last, first = fide_name.split(",", 1)
        return f"{first.strip()} {last.strip()}"
    return fide_name


def _int_or_none(val: str | None) -> int | None:
    if not val:
        return None
    try:
        v = int(val)
        return v if v > 0 else None
    except ValueError:
        return None


# ── Download & parse ──────────────────────────────────────────────────────────

def download_fide_zip() -> bytes:
    print(f"📥  Downloading FIDE rating list from {FIDE_ZIP_URL} …")
    r = requests.get(FIDE_ZIP_URL, headers=REQ_HEADERS, stream=True, timeout=120)
    r.raise_for_status()

    total = int(r.headers.get("content-length", 0))
    chunks = []
    downloaded = 0
    for chunk in r.iter_content(chunk_size=1024 * 256):
        chunks.append(chunk)
        downloaded += len(chunk)
        if total:
            pct = downloaded / total * 100
            print(f"\r   {downloaded // 1_048_576} MB / {total // 1_048_576} MB  ({pct:.0f}%)", end="", flush=True)
    print()
    return b"".join(chunks)


def parse_fide_xml(zip_bytes: bytes, threshold: int, include_inactive: bool = False) -> list[dict]:
    """Extract all active players with classical rating >= threshold from the FIDE XML zip.

    FIDE marks inactive players with a 'flag' element containing 'i' or 'wi'.
    By default these are skipped; pass include_inactive=True to keep them.
    """
    print(f"📂  Extracting and parsing XML (threshold: {threshold}) …")

    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        xml_files = [n for n in zf.namelist() if n.endswith(".xml")]
        if not xml_files:
            raise RuntimeError(f"No XML file found in archive. Contents: {zf.namelist()}")
        xml_filename = xml_files[0]
        print(f"   Using: {xml_filename}")
        xml_bytes = zf.read(xml_filename)

    players = []
    total_parsed = 0
    skipped_inactive = 0

    # iterparse is memory-efficient for large XML files (~45 MB)
    context = ET.iterparse(io.BytesIO(xml_bytes), events=("end",))
    for _event, elem in context:
        if elem.tag != "player":
            continue

        total_parsed += 1
        if total_parsed % 100_000 == 0:
            print(f"   … scanned {total_parsed:,} players, found {len(players)} above {threshold}")

        rating = _int_or_none(elem.findtext("rating") or elem.findtext("SRtng"))
        if rating is None or rating < threshold:
            elem.clear()
            continue

        # FIDE flag: 'i' = inactive, 'wi' = woman inactive
        flag = (elem.findtext("flag") or elem.findtext("Flag") or "").strip().lower()
        is_inactive = flag in ("i", "wi")
        if is_inactive and not include_inactive:
            skipped_inactive += 1
            elem.clear()
            continue

        fide_name   = (elem.findtext("name") or "").strip()
        canon_name  = normalize_name(fide_name)
        fide_id     = (elem.findtext("fideid") or "").strip() or None
        fed         = (elem.findtext("country") or elem.findtext("Fed") or "").strip()
        title_code  = (elem.findtext("title") or "").strip().lower()
        birth_str   = (elem.findtext("birthday") or elem.findtext("Born") or "").strip()
        birth_year  = _int_or_none(birth_str)

        rapid  = _int_or_none(elem.findtext("rapid_rating")  or elem.findtext("RRtng"))
        blitz  = _int_or_none(elem.findtext("blitz_rating")  or elem.findtext("BRtng"))

        country_iso2 = FIDE_TO_ISO2.get(fed.upper()) if fed else None
        title        = TITLE_MAP.get(title_code)

        players.append({
            "id":             slugify(canon_name),
            "name":           canon_name,
            "fide_id":        fide_id,
            "fide_classical": rating,
            "fide_rapid":     rapid,
            "fide_blitz":     blitz,
            "title":          title,
            "country":        country_iso2,
            "birth_year":     birth_year,
            # Don't overwrite avatar/chess_com_username/lichess_username
            # — those are populated by fetch_players.py / setup scripts.
        })

        elem.clear()

    inactive_note = f", skipped {skipped_inactive} inactive" if skipped_inactive else ""
    print(f"   Scanned {total_parsed:,} total players, found {len(players)} at {threshold}+{inactive_note}")
    return players


# ── Upsert ────────────────────────────────────────────────────────────────────

UPSERT_FIELDS = [
    "id", "name", "fide_id", "fide_classical", "fide_rapid", "fide_blitz",
    "title", "country", "birth_year",
]

def upsert_players(players: list[dict], dry_run: bool) -> None:
    # Deduplicate by id (keep highest-rated if names collide after slugify)
    seen: dict[str, dict] = {}
    for p in sorted(players, key=lambda x: -(x["fide_classical"] or 0)):
        if p["id"] not in seen:
            seen[p["id"]] = p
    unique = list(seen.values())

    print(f"\n{'[DRY RUN] ' if dry_run else ''}💾  Upserting {len(unique)} players into Supabase …")

    if not dry_run:
        from supabase import create_client
        sb = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])

    BATCH = 500
    upserted = 0
    for i in range(0, len(unique), BATCH):
        batch = unique[i : i + BATCH]
        # Only send known fields to avoid schema errors
        rows = [{k: p[k] for k in UPSERT_FIELDS} for p in batch]
        if not dry_run:
            sb.table("players").upsert(
                rows,
                on_conflict="id",
            ).execute()
        upserted += len(batch)
        print(f"   … {upserted}/{len(unique)}")
        if not dry_run:
            time.sleep(0.1)  # be polite to Supabase

    print(f"\n✅  Done — {len(unique)} players upserted")
    if unique:
        top5 = sorted(unique, key=lambda p: -(p["fide_classical"] or 0))[:5]
        print("   Top 5 by classical rating:")
        for p in top5:
            print(f"     {p['fide_classical']}  {p['name']}  ({p['country'] or '?'})")


# ── Main ──────────────────────────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(
        description="Seed FIDE 2700+ players into Supabase from the official rating list."
    )
    parser.add_argument(
        "--threshold", type=int, default=2700,
        help="Minimum classical rating to include (default: 2700)"
    )
    parser.add_argument(
        "--dry-run", action="store_true",
        help="Parse and print results without writing to Supabase"
    )
    parser.add_argument(
        "--include-inactive", action="store_true",
        help="Include FIDE-inactive players (e.g. retired players like Kasparov)"
    )
    args = parser.parse_args()

    zip_bytes = download_fide_zip()
    players   = parse_fide_xml(zip_bytes, args.threshold, include_inactive=args.include_inactive)

    if not players:
        print("⚠️  No players found above threshold — check download or threshold value.")
        sys.exit(1)

    upsert_players(players, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
