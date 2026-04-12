// lib/draft-store.js
// Draft session state management — persists to Supabase + localStorage fallback

import { DraftRules } from './draft-rules.js';
import { DEFAULT_DRAFT_CONFIG, DRAFT_STATUS } from './draft-config.js';
import { dataStore } from './data-store.js';

const LOCAL_SESSION_KEY = 'chess_fl_draft_session_id';

export class DraftStore {
  constructor() {
    this.draft = null;
    this.rules = null;
    this._listeners = [];
    // Try to restore the last session ID from localStorage
    this._sessionId = localStorage.getItem(LOCAL_SESSION_KEY) || null;
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  /**
   * Create a new draft session and persist it to Supabase.
   * @param {Object}   config        Draft config (default: DEFAULT_DRAFT_CONFIG)
   * @param {Array}    players       [{name: 'Alice'}, {name: 'Bob'}]
   * @param {string}   tournamentId  Tournament to draft for (required)
   * @param {string[]} poolPlayerIds IDs of players eligible to be drafted (tournament pool)
   */
  async createDraft(config = DEFAULT_DRAFT_CONFIG, players, tournamentId = null, poolPlayerIds = []) {
    this.rules = new DraftRules(config);
    const sessionId = `draft_${Date.now()}`;

    this.draft = {
      id: sessionId,
      status: DRAFT_STATUS.SETUP,
      player1_name: players[0]?.name || 'Player 1',
      player2_name: players[1]?.name || 'Player 2',
      tournament_id: tournamentId,
      picks_data: JSON.stringify({
        config,
        picks: [],
        currentPickIndex: 0,
        rosters: { player1: [], player2: [] },
        poolPlayerIds,
      }),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    // Persist to Supabase
    try {
      const saved = await dataStore.upsertDraftSession(this.draft);
      this.draft = saved;
    } catch (err) {
      console.warn('[DraftStore] Supabase unavailable, running locally:', err.message);
    }

    this._sessionId = this.draft.id;
    localStorage.setItem(LOCAL_SESSION_KEY, this._sessionId);
    this._notify();
    return this.draft;
  }

  /**
   * Load an existing draft session by ID.
   * @param {string} sessionId
   */
  async loadDraft(sessionId) {
    try {
      this.draft = await dataStore.getDraftSession(sessionId);
      this._sessionId = sessionId;
      localStorage.setItem(LOCAL_SESSION_KEY, sessionId);
      this.rules = new DraftRules(this._picksData().config);
      this._notify();
      return this.draft;
    } catch (err) {
      console.error('[DraftStore] Could not load draft:', err);
      return null;
    }
  }

  /**
   * Load the last active draft (from localStorage hint).
   */
  async loadLastDraft() {
    if (!this._sessionId) return null;
    return this.loadDraft(this._sessionId);
  }

  // ── State transitions ─────────────────────────────────────────────────────

  async startDraft() {
    if (!this.draft) throw new Error('No draft created');
    if (this.draft.status !== DRAFT_STATUS.SETUP) throw new Error('Draft already started');
    this.draft.status = DRAFT_STATUS.IN_PROGRESS;
    await this._persist();
    this._notify();
  }

  /**
   * Make a pick for the current player.
   * @param {string} playerId  Chess player ID (from Supabase players table)
   * @returns {{ success: boolean, error?: string, pick?: Object }}
   */
  async makePick(playerId) {
    if (!this.draft || this.draft.status !== DRAFT_STATUS.IN_PROGRESS) {
      return { success: false, error: 'Draft not active' };
    }

    const pd = this._picksData();
    const draftedIds = pd.picks.map(p => p.playerId);
    const validation = this.rules.validatePick(playerId, draftedIds, pd.poolPlayerIds ?? []);
    if (!validation.valid) return { success: false, error: validation.reason };

    const pickIndex = pd.currentPickIndex;
    const playerIndex = this.rules.getPlayerForPick(pickIndex);
    const fantasyPlayer = playerIndex === 0 ? 'player1' : 'player2';

    const pick = {
      pickNumber: pickIndex + 1,
      round: this.rules.getRoundForPick(pickIndex),
      fantasyPlayer,
      playerId,
      timestamp: new Date().toISOString(),
    };

    pd.picks.push(pick);
    pd.rosters[fantasyPlayer].push(playerId);
    pd.currentPickIndex++;

    if (this.rules.isDraftComplete(pd.currentPickIndex)) {
      this.draft.status = DRAFT_STATUS.COMPLETED;
    }

    this.draft.picks_data = JSON.stringify(pd);
    await this._persist();
    this._notify();

    return { success: true, pick };
  }

  /**
   * Undo the last pick.
   */
  async undoLastPick() {
    if (!this.draft) return false;
    const pd = this._picksData();
    if (pd.picks.length === 0) return false;

    const lastPick = pd.picks.pop();
    const roster = pd.rosters[lastPick.fantasyPlayer];
    const idx = roster.indexOf(lastPick.playerId);
    if (idx > -1) roster.splice(idx, 1);
    pd.currentPickIndex--;
    if (this.draft.status === DRAFT_STATUS.COMPLETED) {
      this.draft.status = DRAFT_STATUS.IN_PROGRESS;
    }

    this.draft.picks_data = JSON.stringify(pd);
    await this._persist();
    this._notify();
    return true;
  }

  // ── Selectors ────────────────────────────────────────────────────────────

  /** Parsed picks data object */
  _picksData() {
    try {
      return JSON.parse(this.draft.picks_data);
    } catch {
      return { config: DEFAULT_DRAFT_CONFIG, picks: [], currentPickIndex: 0, rosters: { player1: [], player2: [] } };
    }
  }

  get status()           { return this.draft?.status ?? null; }
  get currentPickIndex() { return this._picksData().currentPickIndex; }
  get picks()            { return this._picksData().picks; }
  get rosters()          { return this._picksData().rosters; }
  get config()           { return this._picksData().config; }
  get poolPlayerIds()    { return this._picksData().poolPlayerIds ?? []; }

  /** Index (0 or 1) of the player whose turn it is to pick */
  get currentPlayerIndex() {
    if (!this.rules || this.draft?.status !== DRAFT_STATUS.IN_PROGRESS) return null;
    return this.rules.getPlayerForPick(this.currentPickIndex);
  }

  /** Name of the player whose turn it is */
  get currentPlayerName() {
    const idx = this.currentPlayerIndex;
    if (idx === null) return null;
    return idx === 0 ? this.draft.player1_name : this.draft.player2_name;
  }

  // ── Persistence ──────────────────────────────────────────────────────────

  async _persist() {
    try {
      const saved = await dataStore.upsertDraftSession(this.draft);
      this.draft = saved;
    } catch (err) {
      console.warn('[DraftStore] Supabase persist failed, state kept in memory:', err.message);
    }
  }

  // ── Reactivity ───────────────────────────────────────────────────────────

  subscribe(listener) {
    this._listeners.push(listener);
    return () => { this._listeners = this._listeners.filter(l => l !== listener); };
  }

  _notify() {
    this._listeners.forEach(l => l(this.draft));
  }
}

export const draftStore = new DraftStore();
