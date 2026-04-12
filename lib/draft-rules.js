// lib/draft-rules.js
// Snake draft ordering and validation logic

import { DEFAULT_DRAFT_CONFIG, DRAFT_STATUS } from './draft-config.js';

export class DraftRules {
  /**
   * @param {Object} config  Draft configuration
   */
  constructor(config = DEFAULT_DRAFT_CONFIG) {
    this.config = config;
    // Total picks = numPlayers * numRounds (each player picks numRounds times)
    this.totalPicks = config.numPlayers * config.numRounds;
  }

  /**
   * Returns the index (0-based) of the player who picks at position pickIndex.
   * Supports snake, linear, random_snake, and full_pick draft modes.
   * @param {number} pickIndex
   */
  getPlayerForPick(pickIndex) {
    const { draftType = 'snake', numPlayers = 2, numRounds, pickOrderSeed = 0 } = this.config;

    if (draftType === 'full_pick') {
      // P1 picks first numRounds, then P2 picks the remaining numRounds
      return pickIndex < numRounds ? 0 : 1;
    }

    if (draftType === 'linear') {
      return pickIndex % numPlayers;
    }

    // snake and random_snake: order reverses every "round" (numPlayers picks)
    const round      = Math.floor(pickIndex / numPlayers);
    const posInRound = pickIndex % numPlayers;
    let player = round % 2 === 0
      ? posInRound
      : (numPlayers - 1 - posInRound);

    if (draftType === 'random_snake') {
      player = (player + pickOrderSeed) % numPlayers;
    }

    return player;
  }

  /**
   * Returns the 1-based round number for a pick index.
   * @param {number} pickIndex
   */
  getRoundForPick(pickIndex) {
    return Math.floor(pickIndex / this.config.numPlayers) + 1;
  }

  /**
   * Returns true if the draft is complete.
   * @param {number} currentPickIndex
   */
  isDraftComplete(currentPickIndex) {
    return currentPickIndex >= this.totalPicks;
  }

  /**
   * Validate that a player can be picked.
   * @param {string}   playerId
   * @param {string[]} draftedIds   Already-picked player IDs
   * @param {string[]} [validPoolIds]  Allowed player IDs (tournament pool). If provided, picks outside the pool are rejected.
   */
  validatePick(playerId, draftedIds, validPoolIds) {
    if (draftedIds.includes(playerId)) {
      return { valid: false, reason: 'Player already drafted' };
    }
    if (validPoolIds && validPoolIds.length > 0 && !validPoolIds.includes(playerId)) {
      return { valid: false, reason: 'Player is not in the tournament pool' };
    }
    return { valid: true };
  }
}
