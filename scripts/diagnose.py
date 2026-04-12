#!/usr/bin/env python3
"""Diagnose current state: compare Lichess broadcast with Supabase DB."""
import json, ssl, urllib.request
from collections import defaultdict

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

def fetch(url, headers=None):
    req = urllib.request.Request(url, headers=headers or {})
    return json.loads(urllib.request.urlopen(req, context=ctx).read())

SB_URL = 'https://gmmixhwvpochyoxqiqck.supabase.co/rest/v1'
SB_KEY = 'sb_publishable_HMPiPJZ5WVBjPPh6pm9i3w_11AEKpss'
SB_HEADERS = {'apikey': SB_KEY, 'Authorization': f'Bearer {SB_KEY}'}

def sb_get(path):
    return fetch(f'{SB_URL}/{path}', SB_HEADERS)

# 1. Lichess broadcast
print('=== LICHESS BROADCAST STATUS ===')
broadcast = fetch('https://lichess.org/api/broadcast/BLA70Vds', {'Accept': 'application/json'})
lichess_rounds = broadcast.get('rounds', [])
for r in lichess_rounds:
    status = 'LIVE' if r.get('ongoing') else ('upcoming' if not r.get('finished') else 'finished')
    print(f"  {r['name']}: {status}")
finished_count = sum(1 for r in lichess_rounds if r.get('finished'))
live_count = sum(1 for r in lichess_rounds if r.get('ongoing'))
print(f"\n  Total: {finished_count} finished, {live_count} live, {len(lichess_rounds) - finished_count - live_count} upcoming")

# 2. Supabase rounds
print('\n=== SUPABASE ROUNDS ===')
rounds = sb_get('rounds?select=id,round_number,status,lichess_round_id&order=round_number')
print(f"Rounds in DB: {len(rounds)}")
for r in rounds:
    print(f"  R{r['round_number']}: status={r['status']}  lichess_id={r.get('lichess_round_id','?')}")

# 3. Supabase games
print('\n=== SUPABASE GAMES ===')
games = sb_get('games?select=id,round_id,white_player_id,black_player_id,result&order=round_id')
print(f"Total games in DB: {len(games)}")
by_round = defaultdict(list)
for g in games:
    by_round[g['round_id']].append(g)
for rid in sorted(by_round.keys()):
    results = [g['result'] for g in by_round[rid]]
    print(f"  {rid}: {len(results)} games  {results}")

# 4. Scores
print('\n=== DB STANDINGS (from games table) ===')
scores = defaultdict(lambda: {'w':0,'d':0,'l':0,'pts':0.0})
for g in games:
    w, b, r = g['white_player_id'], g['black_player_id'], g['result']
    if r == '1-0':
        scores[w]['w'] += 1; scores[w]['pts'] += 1; scores[b]['l'] += 1
    elif r == '0-1':
        scores[b]['w'] += 1; scores[b]['pts'] += 1; scores[w]['l'] += 1
    elif r == '1/2-1/2':
        scores[w]['d'] += 1; scores[w]['pts'] += 0.5; scores[b]['d'] += 1; scores[b]['pts'] += 0.5
print(f"Unique players: {len(scores)}")
for name, s in sorted(scores.items(), key=lambda x: -x[1]['pts']):
    total = s['w'] + s['d'] + s['l']
    print(f"  {name:<25} {s['pts']:>5.1f}  W:{s['w']}  D:{s['d']}  L:{s['l']}  ({total} games)")

# 5. Check for duplicate player IDs
print('\n=== DUPLICATE PLAYER CHECK ===')
player_ids = set()
for g in games:
    player_ids.add(g['white_player_id'])
    player_ids.add(g['black_player_id'])
pragg = [p for p in player_ids if 'pragg' in p]
weiyi = [p for p in player_ids if 'wei' in p or 'yi-wei' in p]
print(f"Pragg variants in games: {pragg}")
print(f"Wei Yi variants in games: {weiyi}")
