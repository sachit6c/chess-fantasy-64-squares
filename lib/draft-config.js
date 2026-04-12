// lib/draft-config.js
// Default draft configuration and status constants

export const DRAFT_STATUS = {
  SETUP:       'setup',
  IN_PROGRESS: 'in_progress',
  COMPLETED:   'completed',
};

export const DRAFT_TYPES = {
  SNAKE:        'snake',
  LINEAR:       'linear',
  RANDOM_SNAKE: 'random_snake',
  FULL_PICK:    'full_pick',
};

export const DRAFT_TYPE_META = {
  snake: {
    label: 'Snake Draft',
    description: 'Order reverses each round: P1→P2→P2→P1→P1→P2…',
  },
  linear: {
    label: 'Linear Draft',
    description: 'Same order every round: P1→P2→P1→P2…',
  },
  random_snake: {
    label: 'Random Snake',
    description: 'Coin-flip decides who picks first, then snakes.',
  },
  full_pick: {
    label: 'Player 1 Picks First',
    description: 'P1 chooses all their players first, then P2 picks from the remainder.',
  },
};

export const DEFAULT_DRAFT_CONFIG = {
  numPlayers:   2,       // Only 2-player H2H supported
  numRounds:    6,       // Each player picks 6 chess players (auto-updated by UI)
  draftType:    'snake', // 1-2-2-2-...-1 snake order
};
