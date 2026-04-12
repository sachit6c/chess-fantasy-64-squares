// lib/fantasy-scoring-config.js
// Point values for the chess fantasy league scoring system

export const SCORING = {
  // ── Per-game points ──────────────────────────────────────────────────────
  WIN:  3,     // Player wins their game
  DRAW: 1,     // Player draws their game
  LOSS: 0,     // Player loses (no points)

  // ── Upset bonus (win vs higher-rated) ───────────────────────────────────
  UPSET_THRESHOLD: 50,   // Rating points difference to qualify as an "upset"
  UPSET_BONUS: 2,        // Additional points awarded for an upset win

  // ── Final standings bonus (round-robin) ─────────────────────────────────
  // Awarded after the tournament ends, based on final ranking
  STANDING_BONUS: {
    1: 20,   // 1st place
    2: 14,   // 2nd place
    3: 10,   // 3rd place
    4:  7,
    5:  5,
    6:  3,
    7:  2,
    8:  1,
  },

  // ── Bonus: performance rating milestone ────────────────────────────────
  PERF_RATING_BONUS_THRESHOLD: 100,  // TPR must exceed FIDE rating by this much
  PERF_RATING_BONUS: 5,

  // ── Unbeaten bonus (no losses in tournament) ────────────────────────────
  UNBEATEN_BONUS: 5,
};

/**
 * Point categories for display in the UI.
 */
export const SCORING_LABELS = [
  { key: 'win_points',     label: 'Win',                 value: SCORING.WIN,             unit: 'pts/game' },
  { key: 'draw_points',    label: 'Draw',                value: SCORING.DRAW,            unit: 'pts/game' },
  { key: 'upset_bonus',    label: 'Upset bonus',         value: SCORING.UPSET_BONUS,     unit: `pts (vs +${SCORING.UPSET_THRESHOLD} rated)` },
  { key: 'unbeaten_bonus', label: 'Unbeaten tournament', value: SCORING.UNBEATEN_BONUS,  unit: 'pts (bonus)' },
  { key: 'standing_1st',   label: '1st place finish',    value: SCORING.STANDING_BONUS[1], unit: 'pts' },
  { key: 'standing_2nd',   label: '2nd place finish',    value: SCORING.STANDING_BONUS[2], unit: 'pts' },
  { key: 'standing_3rd',   label: '3rd place finish',    value: SCORING.STANDING_BONUS[3], unit: 'pts' },
];
