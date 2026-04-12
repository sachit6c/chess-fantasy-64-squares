// lib/data-store.js
// Supabase-backed data layer for the chess fantasy league

import { supabase } from './supabase-client.js';

class DataStore {
  constructor() {
    this._cache = new Map();
    this._cacheTime = 60_000; // 1 minute TTL for Supabase reads
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  _cacheKey(key) { return key; }

  _getCached(key) {
    const entry = this._cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.ts > this._cacheTime) { this._cache.delete(key); return null; }
    return entry.data;
  }

  _setCached(key, data) {
    this._cache.set(key, { data, ts: Date.now() });
  }

  _handleError(context, error) {
    console.error(`[DataStore] ${context}:`, error);
    throw error;
  }

  // ── Players ───────────────────────────────────────────────────────────────

  async getPlayers() {
    const key = 'players:all';
    const cached = this._getCached(key);
    if (cached) return cached;

    const { data, error } = await supabase
      .from('players')
      .select('*')
      .order('fide_classical', { ascending: false });

    if (error) this._handleError('getPlayers', error);
    this._setCached(key, data);
    return data;
  }

  async getPlayer(playerId) {
    const key = `player:${playerId}`;
    const cached = this._getCached(key);
    if (cached) return cached;

    const { data, error } = await supabase
      .from('players')
      .select('*')
      .eq('id', playerId)
      .single();

    if (error) this._handleError(`getPlayer(${playerId})`, error);
    this._setCached(key, data);
    return data;
  }

  // ── Tournaments ───────────────────────────────────────────────────────────

  async getTournaments() {
    const key = 'tournaments:all';
    const cached = this._getCached(key);
    if (cached) return cached;

    const { data, error } = await supabase
      .from('tournaments')
      .select('*')
      .order('start_date', { ascending: false });

    if (error) this._handleError('getTournaments', error);
    this._setCached(key, data);
    return data;
  }

  async getTournament(tournamentId) {
    const key = `tournament:${tournamentId}`;
    const cached = this._getCached(key);
    if (cached) return cached;

    const { data, error } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', tournamentId)
      .single();

    if (error) this._handleError(`getTournament(${tournamentId})`, error);
    this._setCached(key, data);
    return data;
  }

  async getTournamentPlayers(tournamentId) {
    const key = `tournament_players:${tournamentId}`;
    const cached = this._getCached(key);
    if (cached) return cached;

    const { data, error } = await supabase
      .from('tournament_players')
      .select('*, player:players(*)')
      .eq('tournament_id', tournamentId)
      .order('seed');

    if (error) this._handleError(`getTournamentPlayers(${tournamentId})`, error);
    const result = data.map(row => ({ ...row.player, seed: row.seed }));
    this._setCached(key, result);
    return result;
  }

  // ── Rounds & Games ────────────────────────────────────────────────────────

  async getRounds(tournamentId) {
    const key = `rounds:${tournamentId}`;
    const cached = this._getCached(key);
    if (cached) return cached;

    const { data, error } = await supabase
      .from('rounds')
      .select('*')
      .eq('tournament_id', tournamentId)
      .order('round_number');

    if (error) this._handleError(`getRounds(${tournamentId})`, error);
    this._setCached(key, data);
    return data;
  }

  async getGames(roundId) {
    const key = `games:${roundId}`;
    const cached = this._getCached(key);
    if (cached) return cached;

    const { data, error } = await supabase
      .from('games')
      .select(`
        *,
        white_player:players!games_white_player_id_fkey(*),
        black_player:players!games_black_player_id_fkey(*)
      `)
      .eq('round_id', roundId);

    if (error) this._handleError(`getGames(${roundId})`, error);
    this._setCached(key, data);
    return data;
  }

  async getGame(gameId) {
    const key = `game:${gameId}`;
    const cached = this._getCached(key);
    if (cached) return cached;

    const { data, error } = await supabase
      .from('games')
      .select(`
        *,
        white_player:players!games_white_player_id_fkey(*),
        black_player:players!games_black_player_id_fkey(*)
      `)
      .eq('id', gameId)
      .single();

    if (error) this._handleError(`getGame(${gameId})`, error);
    this._setCached(key, data);
    return data;
  }

  // ── Draft sessions ────────────────────────────────────────────────────────

  async getDraftSession(sessionId) {
    const { data, error } = await supabase
      .from('draft_sessions')
      .select('*')
      .eq('id', sessionId)
      .single();

    if (error) this._handleError(`getDraftSession(${sessionId})`, error);
    return data;
  }

  async upsertDraftSession(session) {
    const { data, error } = await supabase
      .from('draft_sessions')
      .upsert({ ...session, updated_at: new Date().toISOString() })
      .select()
      .single();

    if (error) this._handleError('upsertDraftSession', error);
    return data;
  }

  // ── Standings (computed from games) ───────────────────────────────────────

  async getStandings(tournamentId) {
    const players = await this.getTournamentPlayers(tournamentId);
    const rounds = await this.getRounds(tournamentId);

    // Fetch games from ALL rounds — game results already handle in-progress
    // games (result === '*') so we don't need to filter by round status.
    // This avoids missing data when round status can't be updated (RLS).
    const allGames = [];
    for (const round of rounds) {
      const games = await this.getGames(round.id);
      allGames.push(...games);
    }

    // Tally scores
    const scoreMap = new Map(players.map(p => [p.id, {
      player: p,
      score: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      games: []
    }]));

    for (const game of allGames) {
      const w = scoreMap.get(game.white_player_id);
      const b = scoreMap.get(game.black_player_id);

      if (game.result === '1-0') {
        if (w) { w.score += 1; w.wins++;   w.games.push({ result: 'win',  opponent: game.black_player_id }); }
        if (b) { b.losses++;                b.games.push({ result: 'loss', opponent: game.white_player_id }); }
      } else if (game.result === '0-1') {
        if (b) { b.score += 1; b.wins++;   b.games.push({ result: 'win', opponent: game.white_player_id }); }
        if (w) { w.losses++;               w.games.push({ result: 'loss', opponent: game.black_player_id }); }
      } else if (game.result === '1/2-1/2') {
        if (w) { w.score += 0.5; w.draws++; w.games.push({ result: 'draw', opponent: game.black_player_id }); }
        if (b) { b.score += 0.5; b.draws++; b.games.push({ result: 'draw', opponent: game.white_player_id }); }
      }
    }

    return [...scoreMap.values()]
      .sort((a, b) => b.score - a.score || b.wins - a.wins)
      .map((entry, i) => ({ ...entry, rank: i + 1 }));
  }

  /** Invalidate a specific cache entry (e.g. after live sync) */
  invalidate(key) {
    this._cache.delete(key);
  }

  /** Invalidate all cache entries matching a prefix */
  invalidatePrefix(prefix) {
    for (const key of this._cache.keys()) {
      if (key.startsWith(prefix)) this._cache.delete(key);
    }
  }
}

export const dataStore = new DataStore();
