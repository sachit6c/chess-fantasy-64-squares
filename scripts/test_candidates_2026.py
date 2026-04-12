#!/usr/bin/env python3
"""
scripts/test_candidates_2026.py
Validate Candidates 2026 data in Supabase against known Wikipedia results.

Results source: https://en.wikipedia.org/wiki/FIDE_Candidates_Tournament_2026
"Points by round" table — cumulative W-L differential after each round.

Usage:
    python scripts/test_candidates_2026.py
"""

import os
import sys
from dotenv import load_dotenv

load_dotenv()
from supabase import create_client

sb = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])

TOURNAMENT_ID = "candidates-2026"

# ── Expected values from Wikipedia ───────────────────────────────────────────
# Cumulative W-L differential (wins minus losses) after each completed round.
# Format: { "player_id": [after_r1, after_r2, after_r3, after_r4, after_r5] }
EXPECTED_WL_DIFF = {
    "javokhir-sindarov":  [+1, +1, +2, +3, +4],
    "fabiano-caruana":    [+1, +1, +2, +1, +2],
    "r-praggnanandhaa":   [+1, +1,  0,  0,  0],
    "anish-giri":         [-1, -1, -1,  0,  0],
    "matthias-bluebaum":  [ 0,  0,  0,  0, -1],
    "wei-yi":             [ 0,  0, -1, -1, -1],
    "hikaru-nakamura":    [-1, -1, -1, -1, -2],
    "andrey-esipenko":    [-1, -1, -1, -2, -2],
}

# Expected chess points (1=win, 0.5=draw, 0=loss) after 5 rounds
EXPECTED_SCORES = {
    "javokhir-sindarov":  4.5,  # 4W 1D → 4 + 0.5
    "fabiano-caruana":    3.5,  # 3W 1D 1L → 3 + 0.5
    "r-praggnanandhaa":   2.5,  # 1W 3D 1L → 1 + 1.5
    "anish-giri":         2.5,  # 1W 3D 1L → 1 + 1.5
    "matthias-bluebaum":  2.0,  # 0W 4D 1L → 0 + 2
    "wei-yi":             2.0,  # 0W 4D 1L → 0 + 2
    "hikaru-nakamura":    1.5,  # 0W 3D 2L → 0 + 1.5
    "andrey-esipenko":    1.5,  # 0W 3D 2L → 0 + 1.5
}

# Expected final standing rank after 5 rounds
EXPECTED_RANKS = {
    "javokhir-sindarov": 1,
    "fabiano-caruana":   2,
    # ranks 3-4 tied; Pragg and Giri both 2.5 — skip exact rank assertion
    "hikaru-nakamura":   7,
    "andrey-esipenko":   8,  # tied last
}

# ── Helpers ───────────────────────────────────────────────────────────────────

PASS = "\033[32m✓\033[0m"
FAIL = "\033[31m✗\033[0m"

def check(desc, actual, expected):
    ok = actual == expected
    symbol = PASS if ok else FAIL
    print(f"  {symbol}  {desc}")
    if not ok:
        print(f"       expected: {expected!r}")
        print(f"       actual:   {actual!r}")
    return ok


# ── Test 1: Tournament metadata ───────────────────────────────────────────────

def test_tournament():
    print("\n── Tournament metadata ──────────────────────────────────────────")
    t = sb.table("tournaments").select("*").eq("id", TOURNAMENT_ID).single().execute().data
    passes = 0
    total = 0

    checks = [
        ("status is 'live'",              t["status"],                "live"),
        ("current_round is 5",             t["current_round"],         5),
        ("lichess_broadcast_id is set",    bool(t.get("lichess_broadcast_id")), True),
    ]
    for desc, actual, expected in checks:
        total += 1
        if check(desc, actual, expected): passes += 1

    return passes, total


# ── Test 2: Players ───────────────────────────────────────────────────────────

def test_players():
    print("\n── Players ──────────────────────────────────────────────────────")
    tp = sb.table("tournament_players").select("player_id,seed,players(name,chess_com_username)") \
           .eq("tournament_id", TOURNAMENT_ID).order("seed").execute().data

    passes = 0
    total = 0

    total += 1
    if check("8 players linked to tournament", len(tp), 8): passes += 1

    # Verify seeds match expected order
    expected_seed_order = [
        "fabiano-caruana",
        "hikaru-nakamura",
        "anish-giri",
        "wei-yi",
        "r-praggnanandhaa",
        "andrey-esipenko",
        "javokhir-sindarov",
        "matthias-bluebaum",
    ]
    actual_ids = [p["player_id"] for p in tp]
    total += 1
    if check("seeds in correct FIDE order", actual_ids, expected_seed_order): passes += 1

    # All have chess.com usernames
    missing_cc = [p["player_id"] for p in tp if not p["players"].get("chess_com_username")]
    total += 1
    if check("all players have chess.com username", missing_cc, []): passes += 1

    return passes, total


# ── Test 3: Rounds ────────────────────────────────────────────────────────────

def test_rounds():
    print("\n── Rounds ───────────────────────────────────────────────────────")
    rounds = sb.table("rounds").select("*").eq("tournament_id", TOURNAMENT_ID).order("round_number").execute().data

    passes = 0
    total = 0

    total += 1
    if check("14 rounds exist", len(rounds), 14): passes += 1

    completed = [r for r in rounds if r["status"] == "completed"]
    total += 1
    if check("5 completed rounds (R1–R5)", len(completed), 5): passes += 1

    upcoming = [r for r in rounds if r["status"] == "upcoming"]
    total += 1
    if check("9 upcoming rounds (R6–R14)", len(upcoming), 9): passes += 1

    # Verify completed rounds have lichess_round_id
    missing_id = [r["id"] for r in completed if not r.get("lichess_round_id")]
    total += 1
    if check("all completed rounds have lichess_round_id", missing_id, []): passes += 1

    return passes, total


# ── Test 4: Games ─────────────────────────────────────────────────────────────

def test_games():
    print("\n── Games ────────────────────────────────────────────────────────")
    games = sb.table("games").select("*") \
               .in_("round_id", [f"{TOURNAMENT_ID}-r{i}" for i in range(1, 6)]) \
               .execute().data

    passes = 0
    total = 0

    total += 1
    if check("20 games total (4 per round × 5 rounds)", len(games), 20): passes += 1

    # No games should have result '*' (all 5 rounds completed)
    unfinished = [g["id"] for g in games if g["result"] == "*"]
    total += 1
    if check("all games have a result (no '*')", unfinished, []): passes += 1

    # Specific game results cross-checked from Lichess/Wikipedia
    EXPECTED_GAME_RESULTS = {
        f"{TOURNAMENT_ID}-r1_fabiano-caruana_hikaru-nakamura":   "1-0",
        f"{TOURNAMENT_ID}-r1_r-praggnanandhaa_anish-giri":       "1-0",
        f"{TOURNAMENT_ID}-r1_matthias-bluebaum_wei-yi":          "1/2-1/2",
        f"{TOURNAMENT_ID}-r1_javokhir-sindarov_andrey-esipenko": "1-0",
        f"{TOURNAMENT_ID}-r2_andrey-esipenko_hikaru-nakamura":   "1/2-1/2",
        f"{TOURNAMENT_ID}-r2_anish-giri_fabiano-caruana":        "1/2-1/2",
        f"{TOURNAMENT_ID}-r2_wei-yi_r-praggnanandhaa":           "1/2-1/2",
        f"{TOURNAMENT_ID}-r2_javokhir-sindarov_matthias-bluebaum": "1/2-1/2",
        f"{TOURNAMENT_ID}-r3_r-praggnanandhaa_javokhir-sindarov": "0-1",
        f"{TOURNAMENT_ID}-r3_fabiano-caruana_wei-yi":             "1-0",
        f"{TOURNAMENT_ID}-r3_hikaru-nakamura_anish-giri":         "1/2-1/2",
        f"{TOURNAMENT_ID}-r3_matthias-bluebaum_andrey-esipenko":  "1/2-1/2",
        f"{TOURNAMENT_ID}-r4_andrey-esipenko_anish-giri":         "0-1",
        f"{TOURNAMENT_ID}-r4_wei-yi_hikaru-nakamura":             "1/2-1/2",
        f"{TOURNAMENT_ID}-r4_javokhir-sindarov_fabiano-caruana":  "1-0",
        f"{TOURNAMENT_ID}-r4_matthias-bluebaum_r-praggnanandhaa": "1/2-1/2",
        f"{TOURNAMENT_ID}-r5_r-praggnanandhaa_andrey-esipenko":   "1/2-1/2",
        f"{TOURNAMENT_ID}-r5_fabiano-caruana_matthias-bluebaum":  "1-0",
        f"{TOURNAMENT_ID}-r5_hikaru-nakamura_javokhir-sindarov":  "0-1",
        f"{TOURNAMENT_ID}-r5_anish-giri_wei-yi":                  "1/2-1/2",
    }

    game_map = {g["id"]: g["result"] for g in games}
    wrong = []
    for gid, expected_result in EXPECTED_GAME_RESULTS.items():
        actual = game_map.get(gid)
        if actual != expected_result:
            wrong.append(f"{gid}: expected {expected_result!r}, got {actual!r}")

    total += 1
    if check(f"all 20 game results match Wikipedia source", wrong, []): passes += 1
    for w in wrong:
        print(f"       {w}")

    return passes, total


# ── Test 5: W-L differential (Wikipedia Points-by-Round table) ───────────────

def _compute_wl_diffs(games_by_round, player_ids, rounds_list):
    """Compute cumulative W-L diff per player per round."""
    diffs = {pid: [] for pid in player_ids}
    running = {pid: 0 for pid in player_ids}

    for round_id in [f"{TOURNAMENT_ID}-r{i}" for i in range(1, 6)]:
        games = games_by_round.get(round_id, [])
        for pid in player_ids:
            delta = 0
            for g in games:
                if g["white_player_id"] == pid:
                    if g["result"] == "1-0":   delta += 1
                    elif g["result"] == "0-1": delta -= 1
                elif g["black_player_id"] == pid:
                    if g["result"] == "0-1":   delta += 1
                    elif g["result"] == "1-0": delta -= 1
            running[pid] += delta
            diffs[pid].append(running[pid])

    return diffs


def test_wl_differential():
    print("\n── W-L differential (Wikipedia 'Points by Round' table) ────────")
    games = sb.table("games").select("*") \
               .in_("round_id", [f"{TOURNAMENT_ID}-r{i}" for i in range(1, 6)]) \
               .execute().data

    games_by_round = {}
    for g in games:
        games_by_round.setdefault(g["round_id"], []).append(g)

    player_ids = list(EXPECTED_WL_DIFF.keys())
    actual_diffs = _compute_wl_diffs(games_by_round, player_ids, range(1, 6))

    passes = 0
    total = 0

    for pid, expected in EXPECTED_WL_DIFF.items():
        total += 1
        name = pid.replace("-", " ").title()
        if check(f"{name}: {expected}", actual_diffs[pid], expected): passes += 1

    return passes, total


# ── Test 6: Chess standings (1/0.5/0 scoring) ────────────────────────────────

def test_standings():
    print("\n── Chess standings (1 / ½ / 0 scoring) ─────────────────────────")
    games = sb.table("games").select("*") \
               .in_("round_id", [f"{TOURNAMENT_ID}-r{i}" for i in range(1, 6)]) \
               .execute().data

    score_map = {pid: 0.0 for pid in EXPECTED_SCORES}
    for g in games:
        w, b, r = g["white_player_id"], g["black_player_id"], g["result"]
        if r == "1-0":
            if w in score_map: score_map[w] += 1
        elif r == "0-1":
            if b in score_map: score_map[b] += 1
        elif r == "1/2-1/2":
            if w in score_map: score_map[w] += 0.5
            if b in score_map: score_map[b] += 0.5

    passes = 0
    total = 0
    for pid, expected_score in EXPECTED_SCORES.items():
        total += 1
        name = pid.replace("-", " ").title()
        if check(f"{name}: {expected_score} pts", score_map.get(pid), expected_score): passes += 1

    # Verify rank order (by score desc)
    sorted_players = sorted(score_map, key=lambda p: score_map[p], reverse=True)
    total += 1
    if check("Sindarov leads with most points", sorted_players[0], "javokhir-sindarov"): passes += 1
    total += 1
    if check("Caruana is 2nd", sorted_players[1], "fabiano-caruana"): passes += 1

    return passes, total


# ── Main ──────────────────────────────────────────────────────────────────────

def main():
    print("=" * 60)
    print("  FIDE Candidates 2026 — Data Validation vs Wikipedia")
    print("=" * 60)

    suites = [
        test_tournament,
        test_players,
        test_rounds,
        test_games,
        test_wl_differential,
        test_standings,
    ]

    total_pass = 0
    total_fail = 0

    for suite in suites:
        p, t = suite()
        total_pass += p
        total_fail += t - p

    print("\n" + "=" * 60)
    color = "\033[32m" if total_fail == 0 else "\033[31m"
    print(f"  {color}Results: {total_pass} passed, {total_fail} failed\033[0m")
    print("=" * 60)

    sys.exit(0 if total_fail == 0 else 1)


if __name__ == "__main__":
    main()
