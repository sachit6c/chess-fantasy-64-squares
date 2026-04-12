// lib/lichess-api.js
// Lichess Broadcasts API client
// Docs: https://lichess.org/api#tag/Broadcasts

const BASE = 'https://lichess.org/api';

/**
 * Fetch all official broadcasts.
 * Returns an array of broadcast objects.
 */
export async function getBroadcasts() {
  const res = await fetch(`${BASE}/broadcast?nb=50`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) throw new Error(`Lichess broadcasts: ${res.status}`);
  return res.json();
}

/**
 * Fetch a single broadcast tournament.
 * @param {string} broadcastId  e.g. 'WT3VXuBq'
 */
export async function getBroadcastTournament(broadcastId) {
  const res = await fetch(`${BASE}/broadcast/${broadcastId}`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) throw new Error(`Lichess broadcast ${broadcastId}: ${res.status}`);
  return res.json();
}

/**
 * Fetch all rounds (chapters) for a broadcast tournament.
 * @param {string} broadcastId
 */
export async function getBroadcastRounds(broadcastId) {
  const tour = await getBroadcastTournament(broadcastId);
  return tour.rounds || [];
}

/**
 * Fetch the PGN text for a broadcast round.
 * @param {string} roundId  e.g. 'T2o1iJYN'
 * @returns {string} Raw multi-game PGN text
 */
export async function getBroadcastRoundPgn(roundId) {
  const res = await fetch(`${BASE}/broadcast/round/${roundId}.pgn`, {
    headers: { Accept: 'application/x-chess-pgn' }
  });
  if (!res.ok) throw new Error(`Lichess round PGN ${roundId}: ${res.status}`);
  return res.text();
}

/**
 * Parse a multi-game PGN string into an array of individual game objects.
 * Each game object: { headers: {White, Black, Result, ...}, pgn: string }
 * @param {string} pgnText
 * @returns {Array<{headers: Object, pgn: string}>}
 */
export function splitPgn(pgnText) {
  const games = [];
  const gameBlocks = pgnText.split(/\n\n(?=\[)/).filter(Boolean);

  for (const block of gameBlocks) {
    const headerLines = block.match(/\[(\w+)\s+"([^"]*)"\]/g) || [];
    const headers = {};
    for (const line of headerLines) {
      const m = line.match(/\[(\w+)\s+"([^"]*)"\]/);
      if (m) headers[m[1]] = m[2];
    }
    games.push({ headers, pgn: block.trim() });
  }

  return games;
}

/**
 * Fetch the live/latest broadcast round for a tournament:
 * returns the first round that is 'live' or the latest completed round.
 * @param {string} broadcastId
 * @returns {{ broadcastId, roundId, name, status, pgn: string|null }}
 */
export async function getLiveRound(broadcastId) {
  const rounds = await getBroadcastRounds(broadcastId);

  // Prefer a live round; fall back to the last one
  const live = rounds.find(r => r.round?.ongoing);
  const target = live || rounds[rounds.length - 1];

  if (!target) return null;

  let pgn = null;
  try {
    pgn = await getBroadcastRoundPgn(target.round.id);
  } catch (_) {
    // PGN may not be available for upcoming rounds
  }

  return {
    broadcastId,
    roundId: target.round.id,
    name: target.round.name,
    status: target.round.ongoing ? 'live' : (target.round.finished ? 'completed' : 'upcoming'),
    pgn
  };
}
