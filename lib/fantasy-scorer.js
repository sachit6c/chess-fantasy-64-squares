// lib/fantasy-scorer.js
// Compute fantasy points for players in a tournament

import { SCORING } from './fantasy-scoring-config.js';

/**
 * Compute fantasy points for a single player based on their game results.
 *
 * @param {Object}   player         - Player object { id, fide_classical, ... }
 * @param {Object[]} games          - Array of game objects with result + opponent ratings
 * @param {Object[]} allGames       - All tournament games (used for standing computation)
 * @param {number}   finalRank      - Player's final tournament rank (1-based); null if ongoing
 * @param {Object}   playerMap      - Map<playerId, player> for rating lookups
 * @returns {{ total: number, breakdown: Object }}
 */
export function scorePlayerInTournament(player, games, allGames, finalRank, playerMap) {
  const breakdown = {
    win_points:       0,
    draw_points:      0,
    upset_bonus:      0,
    standing_bonus:   0,
    unbeaten_bonus:   0,
    perf_rating_bonus: 0,
  };

  let losses = 0;
  let completedGames = 0;

  for (const game of games) {
    const isWhite  = game.white_player_id === player.id;
    const result   = game.result;
    const oppId    = isWhite ? game.black_player_id : game.white_player_id;
    const opponent = playerMap.get(oppId);
    const oppRating = opponent?.fide_classical ?? 0;
    const myRating  = player.fide_classical    ?? 0;

    if (result === '*') continue; // Game not yet played

    completedGames++;

    const playerWon  = (result === '1-0' && isWhite) || (result === '0-1' && !isWhite);
    const playerDrew = result === '1/2-1/2';
    const playerLost = (result === '1-0' && !isWhite) || (result === '0-1' && isWhite);

    if (playerWon) {
      breakdown.win_points += SCORING.WIN;
      // Upset bonus
      if (oppRating - myRating >= SCORING.UPSET_THRESHOLD) {
        breakdown.upset_bonus += SCORING.UPSET_BONUS;
      }
    } else if (playerDrew) {
      breakdown.draw_points += SCORING.DRAW;
    } else if (playerLost) {
      losses++;
    }
  }

  // Unbeaten bonus (no losses throughout tournament)
  if (completedGames > 0 && losses === 0) {
    breakdown.unbeaten_bonus = SCORING.UNBEATEN_BONUS;
  }

  // Standing bonus (applied once tournament is complete)
  if (finalRank !== null && finalRank !== undefined) {
    breakdown.standing_bonus = SCORING.STANDING_BONUS[finalRank] ?? 0;
  }

  // Performance rating bonus
  if (player.fide_classical && games.length > 0) {
    const tpr = computePerformanceRating(player.id, allGames, playerMap);
    if (tpr !== null && tpr - player.fide_classical >= SCORING.PERF_RATING_BONUS_THRESHOLD) {
      breakdown.perf_rating_bonus = SCORING.PERF_RATING_BONUS;
    }
  }

  const total = Object.values(breakdown).reduce((s, v) => s + v, 0);
  return { total, breakdown };
}

/**
 * Compute fantasy scores for all players in a tournament.
 * Returns an array of { playerId, player, total, breakdown } sorted by total desc.
 *
 * @param {Object[]} standings  - From dataStore.getStandings()
 * @param {Object[]} allGames   - All games in the tournament (all rounds)
 * @param {boolean}  completed  - Whether the tournament has ended
 */
export function scoreTournament(standings, allGames, completed = false) {
  const playerMap = new Map(standings.map(s => [s.player.id, s.player]));

  return standings.map(standing => {
    // Collect just this player's games
    const playerGames = allGames.filter(g =>
      g.white_player_id === standing.player.id ||
      g.black_player_id === standing.player.id
    );

    const finalRank = completed ? standing.rank : null;

    const { total, breakdown } = scorePlayerInTournament(
      standing.player,
      playerGames,
      allGames,
      finalRank,
      playerMap
    );

    return {
      playerId: standing.player.id,
      player:   standing.player,
      total,
      breakdown,
      rank: standing.rank
    };
  }).sort((a, b) => b.total - a.total);
}

/**
 * Compute tournament performance rating (TPR) for a player.
 * Uses simplified formula: average opponent rating + 400 * (wins-losses)/games
 */
export function computePerformanceRating(playerId, allGames, playerMap) {
  const playerGames = allGames.filter(g =>
    (g.white_player_id === playerId || g.black_player_id === playerId) && g.result !== '*'
  );

  if (playerGames.length === 0) return null;

  let oppRatingSum = 0;
  let score = 0;

  for (const game of playerGames) {
    const isWhite = game.white_player_id === playerId;
    const oppId   = isWhite ? game.black_player_id : game.white_player_id;
    const opp     = playerMap.get(oppId);
    if (!opp?.fide_classical) continue;

    oppRatingSum += opp.fide_classical;

    if ((game.result === '1-0' && isWhite) || (game.result === '0-1' && !isWhite)) {
      score += 1;
    } else if (game.result === '1/2-1/2') {
      score += 0.5;
    }
  }

  const n = playerGames.length;
  const avgOpp = oppRatingSum / n;
  return Math.round(avgOpp + 400 * ((score / n) - 0.5));
}

/**
 * Compute total fantasy score across multiple tournaments for a fantasy team.
 *
 * @param {string[]} rosterIds       - Player IDs on this team
 * @param {Array}    multiTournamentScores  - Array of scoreTournament() results
 * @returns {{ total: number, byPlayer: Map<string, number> }}
 */
export function scoreTeam(rosterIds, multiTournamentScores) {
  const byPlayer = new Map();
  let total = 0;

  for (const playerId of rosterIds) {
    let playerTotal = 0;
    for (const tournamentScores of multiTournamentScores) {
      const entry = tournamentScores.find(s => s.playerId === playerId);
      if (entry) playerTotal += entry.total;
    }
    byPlayer.set(playerId, playerTotal);
    total += playerTotal;
  }

  return { total, byPlayer };
}
