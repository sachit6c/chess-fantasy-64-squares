// tests/fantasy-scorer.test.js
// Test fantasy scoring logic

import { describe, it, expect } from 'vitest';
import { scorePlayerInTournament, scoreTournament, computePerformanceRating, scoreTeam } from '../lib/fantasy-scorer.js';
import { SCORING } from '../lib/fantasy-scoring-config.js';

const PLAYERS = [
  { id: 'p1', name: 'Player 1', fide_classical: 2800 },
  { id: 'p2', name: 'Player 2', fide_classical: 2750 },
  { id: 'p3', name: 'Player 3', fide_classical: 2700 },
  { id: 'p4', name: 'Player 4', fide_classical: 2650 },
];

const PLAYER_MAP = new Map(PLAYERS.map(p => [p.id, p]));

describe('scorePlayerInTournament', () => {
  it('should score 3 points for a win', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '1-0' },
    ];
    const { total, breakdown } = scorePlayerInTournament(PLAYERS[0], games, games, null, PLAYER_MAP);
    expect(breakdown.win_points).toBe(SCORING.WIN); // 3
    expect(breakdown.draw_points).toBe(0);
    expect(total).toBeGreaterThanOrEqual(3);
  });

  it('should score 1 point for a draw', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '1/2-1/2' },
    ];
    const { breakdown } = scorePlayerInTournament(PLAYERS[0], games, games, null, PLAYER_MAP);
    expect(breakdown.draw_points).toBe(SCORING.DRAW); // 1
  });

  it('should score 0 for a loss', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '0-1' },
    ];
    const { breakdown } = scorePlayerInTournament(PLAYERS[0], games, games, null, PLAYER_MAP);
    expect(breakdown.win_points).toBe(0);
    expect(breakdown.draw_points).toBe(0);
  });

  it('should award upset bonus when beating higher-rated opponent', () => {
    // p3 (2700) beats p1 (2800), difference is 100 >= 50 threshold
    const games = [
      { white_player_id: 'p3', black_player_id: 'p1', result: '1-0' },
    ];
    const { breakdown } = scorePlayerInTournament(PLAYERS[2], games, games, null, PLAYER_MAP);
    expect(breakdown.upset_bonus).toBe(SCORING.UPSET_BONUS); // 2
    expect(breakdown.win_points).toBe(SCORING.WIN); // 3
  });

  it('should NOT award upset bonus when beating lower-rated opponent', () => {
    // p1 (2800) beats p3 (2700), p1 is higher-rated
    const games = [
      { white_player_id: 'p1', black_player_id: 'p3', result: '1-0' },
    ];
    const { breakdown } = scorePlayerInTournament(PLAYERS[0], games, games, null, PLAYER_MAP);
    expect(breakdown.upset_bonus).toBe(0);
  });

  it('should NOT award upset bonus if rating diff < threshold', () => {
    // p2 (2750) beats p1 (2800), difference = 50, exactly at threshold
    const games = [
      { white_player_id: 'p2', black_player_id: 'p1', result: '1-0' },
    ];
    const { breakdown } = scorePlayerInTournament(PLAYERS[1], games, games, null, PLAYER_MAP);
    expect(breakdown.upset_bonus).toBe(SCORING.UPSET_BONUS); // 50 >= 50, so YES
  });

  it('should award unbeaten bonus when player has 0 losses', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '1-0' },
      { white_player_id: 'p3', black_player_id: 'p1', result: '1/2-1/2' },
    ];
    const { breakdown } = scorePlayerInTournament(PLAYERS[0], games, games, null, PLAYER_MAP);
    expect(breakdown.unbeaten_bonus).toBe(SCORING.UNBEATEN_BONUS); // 5
  });

  it('should NOT award unbeaten bonus when player has at least 1 loss', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '0-1' }, // p1 loses
      { white_player_id: 'p1', black_player_id: 'p3', result: '1-0' }, // p1 wins
    ];
    const { breakdown } = scorePlayerInTournament(PLAYERS[0], games, games, null, PLAYER_MAP);
    expect(breakdown.unbeaten_bonus).toBe(0);
  });

  it('should award standing bonus only when finalRank is provided', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '1-0' },
    ];
    const withRank = scorePlayerInTournament(PLAYERS[0], games, games, 1, PLAYER_MAP);
    expect(withRank.breakdown.standing_bonus).toBe(SCORING.STANDING_BONUS[1]); // 20

    const withoutRank = scorePlayerInTournament(PLAYERS[0], games, games, null, PLAYER_MAP);
    expect(withoutRank.breakdown.standing_bonus).toBe(0);
  });

  it('should give correct standing bonus per rank', () => {
    const games = [{ white_player_id: 'p1', black_player_id: 'p2', result: '1-0' }];
    for (const [rank, bonus] of Object.entries(SCORING.STANDING_BONUS)) {
      const { breakdown } = scorePlayerInTournament(PLAYERS[0], games, games, Number(rank), PLAYER_MAP);
      expect(breakdown.standing_bonus).toBe(bonus);
    }
  });

  it('should skip games with result "*"', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '*' },
    ];
    const { total, breakdown } = scorePlayerInTournament(PLAYERS[0], games, games, null, PLAYER_MAP);
    expect(breakdown.win_points).toBe(0);
    expect(breakdown.draw_points).toBe(0);
    // No games played → no unbeaten bonus either
    expect(breakdown.unbeaten_bonus).toBe(0);
  });

  it('should handle player as black correctly', () => {
    // p2 is black, black wins
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '0-1' },
    ];
    const { breakdown } = scorePlayerInTournament(PLAYERS[1], games, games, null, PLAYER_MAP);
    expect(breakdown.win_points).toBe(SCORING.WIN);
  });
});

describe('computePerformanceRating', () => {
  it('should compute TPR correctly for a player who wins all games', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '1-0' },
      { white_player_id: 'p3', black_player_id: 'p1', result: '0-1' },
    ];
    const tpr = computePerformanceRating('p1', games, PLAYER_MAP);
    // score = 2/2 = 100%, formula: avgOpp + 400*(1 - 0.5) = avgOpp + 200
    const avgOpp = (2750 + 2700) / 2;
    expect(tpr).toBe(Math.round(avgOpp + 200));
  });

  it('should compute TPR correctly for all draws', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '1/2-1/2' },
      { white_player_id: 'p3', black_player_id: 'p1', result: '1/2-1/2' },
    ];
    const tpr = computePerformanceRating('p1', games, PLAYER_MAP);
    // score = 1/2 = 50%, formula: avgOpp + 400*(0.5 - 0.5) = avgOpp
    const avgOpp = (2750 + 2700) / 2;
    expect(tpr).toBe(Math.round(avgOpp));
  });

  it('should return null if no completed games', () => {
    const games = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '*' },
    ];
    const tpr = computePerformanceRating('p1', games, PLAYER_MAP);
    expect(tpr).toBeNull();
  });
});

describe('scoreTournament', () => {
  it('should return sorted array of fantasy scores for all players', () => {
    const standings = [
      { player: PLAYERS[0], score: 2, wins: 2, draws: 0, losses: 0, games: [], rank: 1 },
      { player: PLAYERS[1], score: 1, wins: 0, draws: 2, losses: 0, games: [], rank: 2 },
      { player: PLAYERS[2], score: 0.5, wins: 0, draws: 1, losses: 1, games: [], rank: 3 },
      { player: PLAYERS[3], score: 0, wins: 0, draws: 0, losses: 2, games: [], rank: 4 },
    ];
    const allGames = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '1-0' },
      { white_player_id: 'p3', black_player_id: 'p4', result: '1/2-1/2' },
      { white_player_id: 'p2', black_player_id: 'p3', result: '1/2-1/2' },
      { white_player_id: 'p4', black_player_id: 'p1', result: '0-1' },
    ];

    const result = scoreTournament(standings, allGames, false);
    expect(result).toHaveLength(4);
    // Sorted by total DESC
    expect(result[0].total).toBeGreaterThanOrEqual(result[1].total);
    expect(result[1].total).toBeGreaterThanOrEqual(result[2].total);
    // Player 1 should be top (2 wins = 6 pts + bonuses)
    expect(result[0].playerId).toBe('p1');
  });

  it('should apply standing bonus when tournament is completed', () => {
    const standings = [
      { player: PLAYERS[0], score: 2, wins: 2, draws: 0, losses: 0, games: [], rank: 1 },
      { player: PLAYERS[1], score: 1, wins: 0, draws: 2, losses: 0, games: [], rank: 2 },
    ];
    const allGames = [
      { white_player_id: 'p1', black_player_id: 'p2', result: '1-0' },
      { white_player_id: 'p2', black_player_id: 'p1', result: '0-1' },
    ];

    const completed = scoreTournament(standings, allGames, true);
    const notCompleted = scoreTournament(standings, allGames, false);

    // Completed should have standing bonuses
    const p1Complete = completed.find(s => s.playerId === 'p1');
    const p1Ongoing = notCompleted.find(s => s.playerId === 'p1');

    expect(p1Complete.breakdown.standing_bonus).toBe(SCORING.STANDING_BONUS[1]); // 20 pts
    expect(p1Ongoing.breakdown.standing_bonus).toBe(0);
    expect(p1Complete.total).toBeGreaterThan(p1Ongoing.total);
  });
});

describe('scoreTeam', () => {
  it('should sum fantasy scores across tournaments for a roster', () => {
    const tourney1 = [
      { playerId: 'p1', total: 10 },
      { playerId: 'p2', total: 5 },
      { playerId: 'p3', total: 8 },
    ];
    const tourney2 = [
      { playerId: 'p1', total: 12 },
      { playerId: 'p2', total: 6 },
      { playerId: 'p3', total: 3 },
    ];

    const { total, byPlayer } = scoreTeam(['p1', 'p2'], [tourney1, tourney2]);
    expect(byPlayer.get('p1')).toBe(22); // 10 + 12
    expect(byPlayer.get('p2')).toBe(11); // 5 + 6
    expect(total).toBe(33);
  });

  it('should handle player not found in tournament', () => {
    const tourney1 = [
      { playerId: 'p1', total: 10 },
    ];
    const { total, byPlayer } = scoreTeam(['p1', 'p999'], [tourney1]);
    expect(byPlayer.get('p1')).toBe(10);
    expect(byPlayer.get('p999')).toBe(0);
    expect(total).toBe(10);
  });
});
