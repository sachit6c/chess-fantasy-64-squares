// lib/live-sync.js
// Polling-based live sync: fetches Lichess broadcast PGN and upserts to Supabase
// Intended to run client-side on the tournament detail page while a round is live.

import { supabase } from './supabase-client.js';
import { getBroadcastRoundPgn, splitPgn } from './lichess-api.js';
import { dataStore } from './data-store.js';

const DEFAULT_INTERVAL_MS = 30_000; // 30 seconds

/**
 * Generate lowercase name variants to handle both
 * "Firstname Lastname" and "Lastname, Firstname" PGN formats.
 */
function nameVariants(name) {
  const n = (name ?? '').trim();
  const variants = [n.toLowerCase()];
  if (n.includes(',')) {
    const [last, first] = n.split(',', 2).map(s => s.trim());
    variants.push(`${first} ${last}`.toLowerCase());
    // Also add reversed order (handles "Wei, Yi" ↔ "Wei Yi" where name order is ambiguous)
    variants.push(`${last} ${first}`.toLowerCase());
  } else {
    const parts = n.split(/\s+/);
    if (parts.length >= 2) {
      variants.push(`${parts[parts.length - 1]}, ${parts.slice(0, -1).join(' ')}`.toLowerCase());
      // Also add reversed word order (handles "Praggnanandhaa R" ↔ "R Praggnanandhaa")
      variants.push(`${parts.slice(1).join(' ')} ${parts[0]}`.toLowerCase());
    }
  }
  return variants;
}

export class LiveSync {
  /**
   * @param {string} tournamentId       Supabase tournament ID
   * @param {string} lichessRoundId     Lichess broadcast round ID (e.g. 'T2o1iJYN')
   * @param {Function} onUpdate         Callback(games) invoked whenever new data arrives
   * @param {number}  intervalMs        Polling interval in milliseconds
   */
  constructor(tournamentId, lichessRoundId, onUpdate, intervalMs = DEFAULT_INTERVAL_MS) {
    this.tournamentId   = tournamentId;
    this.lichessRoundId = lichessRoundId;
    this.onUpdate       = onUpdate;
    this.intervalMs     = intervalMs;
    this._timer         = null;
    this._running       = false;
    this._lastPgn       = null;
  }

  /** Start polling. Returns a promise that resolves after the first fetch. */
  async start() {
    if (this._running) return;
    this._running = true;
    await this._sync(); // Immediate first fetch
    this._timer = setInterval(() => this._sync(), this.intervalMs);
  }

  /** Stop polling. */
  stop() {
    this._running = false;
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  async _sync() {
    if (!this._running) return;
    try {
      const pgn = await getBroadcastRoundPgn(this.lichessRoundId);

      // Skip if nothing changed (simple string equality check)
      if (pgn === this._lastPgn) return;
      this._lastPgn = pgn;

      const gameObjects = splitPgn(pgn);
      const updatedGames = await this._upsertGames(gameObjects);

      // Invalidate cache so views reload fresh data
      dataStore.invalidatePrefix(`games:`);
      dataStore.invalidatePrefix(`tournament:`);

      if (this.onUpdate) this.onUpdate(updatedGames);
    } catch (err) {
      console.warn('[LiveSync] Sync error:', err.message);
    }
  }

  /**
   * Upsert game results into Supabase from parsed PGN games.
   * Requires that the round row and player rows already exist in Supabase.
   */
  async _upsertGames(gameObjects) {
    // Fetch the round row so we have the round_id
    const { data: rounds } = await supabase
      .from('rounds')
      .select('id, tournament_id')
      .eq('lichess_round_id', this.lichessRoundId)
      .limit(1);

    const round = rounds?.[0];
    if (!round) {
      console.warn('[LiveSync] Round not found for lichess_round_id:', this.lichessRoundId);
      return [];
    }

    // Fetch players to build name → id map
    const { data: players } = await supabase
      .from('players')
      .select('id, name, lichess_username');

    const nameToId = new Map();
    const lichessToId = new Map();
    for (const p of players || []) {
      nameToId.set(p.name?.toLowerCase(), p.id);
      if (p.lichess_username) lichessToId.set(p.lichess_username.toLowerCase(), p.id);
    }

    const upserts = [];
    for (const { headers, pgn } of gameObjects) {
      const whiteId = nameVariants(headers.White).reduce(
        (found, v) => found ?? lichessToId.get(v) ?? nameToId.get(v), undefined);
      const blackId = nameVariants(headers.Black).reduce(
        (found, v) => found ?? lichessToId.get(v) ?? nameToId.get(v), undefined);

      if (!whiteId || !blackId) {
        console.warn('[LiveSync] Could not find player IDs for:', headers.White, headers.Black);
        continue;
      }

      // Stable game ID: round_id + white + black
      const gameId = `${round.id}_${whiteId}_${blackId}`;

      upserts.push({
        id: gameId,
        round_id: round.id,
        white_player_id: whiteId,
        black_player_id: blackId,
        result: headers.Result ?? '*',
        pgn,
      });
    }

    if (upserts.length === 0) return [];

    const { data, error } = await supabase
      .from('games')
      .upsert(upserts, { onConflict: 'id' })
      .select();

    if (error) console.error('[LiveSync] Upsert error:', error);
    return data || [];
  }
}

/**
 * Sync all non-upcoming rounds for a tournament from Lichess into Supabase.
 * Called by the manual "Refresh" button in the UI.
 *
 * @param {string} tournamentId  Supabase tournament ID
 * @param {Array}  rounds        Round rows from Supabase (must include lichess_round_id, status)
 * @returns {number} Total games upserted
 */
export async function syncAllRounds(tournamentId, rounds) {
  // One player lookup for all rounds
  const { data: players } = await supabase
    .from('players')
    .select('id, name, lichess_username');

  const nameToId = new Map();
  const lichessToId = new Map();
  for (const p of players || []) {
    for (const v of nameVariants(p.name ?? '')) nameToId.set(v, p.id);
    if (p.lichess_username) lichessToId.set(p.lichess_username.toLowerCase(), p.id);
  }

  let total = 0;

  for (const round of rounds) {
    if (round.status === 'upcoming' || !round.lichess_round_id) continue;

    let pgn;
    try {
      pgn = await getBroadcastRoundPgn(round.lichess_round_id);
    } catch (err) {
      console.warn(`[syncAllRounds] Could not fetch PGN for round ${round.id}:`, err.message);
      continue;
    }

    const gameObjects = splitPgn(pgn);
    const upserts = [];

    for (const { headers, pgn: moveText } of gameObjects) {
      const whiteId = nameVariants(headers.White).reduce(
        (found, v) => found ?? lichessToId.get(v) ?? nameToId.get(v), undefined);
      const blackId = nameVariants(headers.Black).reduce(
        (found, v) => found ?? lichessToId.get(v) ?? nameToId.get(v), undefined);

      if (!whiteId || !blackId) {
        console.warn('[syncAllRounds] Unmapped players:', headers.White, 'vs', headers.Black);
        continue;
      }

      upserts.push({
        id:              `${round.id}_${whiteId}_${blackId}`,
        round_id:        round.id,
        white_player_id: whiteId,
        black_player_id: blackId,
        result:          headers.Result ?? '*',
        pgn:             moveText,
      });
    }

    if (upserts.length > 0) {
      const { error } = await supabase
        .from('games')
        .upsert(upserts, { onConflict: 'id' });
      if (error) console.error('[syncAllRounds] Upsert error for round', round.id, error);
      else total += upserts.length;
    }
  }

  dataStore.invalidatePrefix('games:');
  dataStore.invalidatePrefix('tournament:');
  return total;
}
