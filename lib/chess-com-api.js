// lib/chess-com-api.js
// Chess.com Public API client (read-only, no auth)
// Docs: https://www.chess.com/news/view/published-data-api

const BASE = 'https://api.chess.com/pub';

// Chess.com requires a User-Agent header identifying the application
const HEADERS = {
  'User-Agent': '64Squares Chess Fantasy League (contact: your@email.com)'
};

/**
 * Fetch a player's public profile.
 * @param {string} username  Chess.com username (case-insensitive)
 * @returns {Object} profile data including avatar, country, ratings, etc.
 */
export async function getPlayerProfile(username) {
  const res = await fetch(`${BASE}/player/${encodeURIComponent(username.toLowerCase())}`, {
    headers: HEADERS
  });
  if (!res.ok) throw new Error(`Chess.com player ${username}: ${res.status}`);
  return res.json();
}

/**
 * Fetch a player's stats (classical, rapid, blitz ratings).
 * @param {string} username
 */
export async function getPlayerStats(username) {
  const res = await fetch(`${BASE}/player/${encodeURIComponent(username.toLowerCase())}/stats`, {
    headers: HEADERS
  });
  if (!res.ok) throw new Error(`Chess.com stats ${username}: ${res.status}`);
  return res.json();
}

/**
 * Fetch titled players for a given title.
 * @param {'GM'|'WGM'|'IM'|'WIM'|'FM'|'WFM'|'NM'|'WNM'|'CM'|'WCM'} title
 */
export async function getTitledPlayers(title = 'GM') {
  const res = await fetch(`${BASE}/titled/${title}`, { headers: HEADERS });
  if (!res.ok) throw new Error(`Chess.com titled ${title}: ${res.status}`);
  const data = await res.json();
  return data.players || [];
}

/**
 * Batch-fetch profiles for a list of usernames.
 * Respects Chess.com rate limits with a small delay between requests.
 * @param {string[]} usernames
 * @param {number} delayMs  Milliseconds between requests (default: 200ms)
 */
export async function batchGetProfiles(usernames, delayMs = 200) {
  const results = [];
  for (const username of usernames) {
    try {
      const profile = await getPlayerProfile(username);
      results.push(profile);
    } catch (err) {
      console.warn(`[ChessCom] Could not fetch profile for ${username}:`, err.message);
      results.push(null);
    }
    // Polite delay to avoid hitting rate limits
    await new Promise(r => setTimeout(r, delayMs));
  }
  return results;
}

/**
 * Get country code from a Chess.com country URL.
 * e.g. "https://api.chess.com/pub/country/NO" → "NO"
 * @param {string} countryUrl
 */
export function parseCountryCode(countryUrl) {
  if (!countryUrl) return null;
  return countryUrl.split('/').pop();
}
