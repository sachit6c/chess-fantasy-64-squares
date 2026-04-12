// views/game-viewer-view.js
// Interactive PGN game viewer using chess.js + cm-chessboard
// Both libraries are loaded via dynamic ES module imports at runtime.

import { BaseView } from './base-view.js';
import { dataStore } from '../lib/data-store.js';

// Cached dynamic imports so we only pay the network cost once per session.
let _ChessClass    = null;
let _ChessboardMod = null;

async function loadChess() {
  if (_ChessClass) return _ChessClass;
  const mod = await import('https://cdn.jsdelivr.net/npm/chess.js@0.13.4/+esm');
  // chess.js 0.13 exports Chess as a named export and as default
  _ChessClass = mod.Chess ?? mod.default;
  return _ChessClass;
}

async function loadChessboard() {
  if (_ChessboardMod) return _ChessboardMod;
  _ChessboardMod = await import('https://cdn.jsdelivr.net/npm/cm-chessboard@9/src/cm-chessboard.js');
  return _ChessboardMod;
}

export class GameViewerView extends BaseView {
  constructor() {
    super();
    this._board   = null;
    this._chess   = null;
    this._moves   = [];
    this._moveIdx = -1;
    this._Chess   = null;  // cached Chess class reference
  }

  async render(container, { gameId }) {
    super.render(container, { gameId });

    if (!gameId) {
      container.appendChild(this.createErrorMessage('No game specified.'));
      return;
    }

    const spinner = this.createLoadingSpinner();
    container.appendChild(spinner);

    try {
      const game = await dataStore.getGame(gameId);
      if (!game) {
        spinner.remove();
        container.appendChild(this.createErrorMessage('Game not found.'));
        return;
      }
      spinner.remove();
      await this._renderGame(container, game);
    } catch (err) {
      spinner.remove();
      container.appendChild(this.createErrorMessage(`Failed to load game: ${err.message}`));
    }
  }

  async _renderGame(container, game) {
    const white = game.white_player;
    const black = game.black_player;

    // Parse PGN with chess.js (loaded as an ES module)
    try {
      this._Chess = await loadChess();
      if (this._Chess && game.pgn) {
        this._chess = new this._Chess();
        this._chess.loadPgn(game.pgn);
        this._moves = this._chess.history({ verbose: true });
      }
    } catch (err) {
      console.warn('[GameViewer] chess.js load failed:', err);
    }

    const layout = document.createElement('div');
    layout.className = 'game-viewer-layout';
    container.appendChild(layout);

    // ── Board section ──────────────────────────────────────────────────────
    const boardSection = document.createElement('div');
    boardSection.className = 'game-board-section';
    layout.appendChild(boardSection);

    // Black player (top)
    boardSection.appendChild(this._buildPlayerBar(black, 'black'));

    // Board container
    const boardWrap = document.createElement('div');
    boardWrap.className = 'game-board-wrap';
    boardWrap.id = `chess-board-${game.id}`;
    boardSection.appendChild(boardWrap);

    // White player (bottom)
    boardSection.appendChild(this._buildPlayerBar(white, 'white'));

    // Navigation controls
    boardSection.appendChild(this._buildControls());

    // ── Info / move list section ───────────────────────────────────────────
    const infoSection = document.createElement('div');
    infoSection.className = 'game-info-section';
    layout.appendChild(infoSection);

    // Game info card
    infoSection.appendChild(this._buildInfoCard(game, white, black));

    // Move list
    infoSection.appendChild(this._buildMoveList());

    // Init board after DOM is ready (async because cm-chessboard is a dynamic import)
    requestAnimationFrame(() => {
      this._initBoard(boardWrap, game).catch(err =>
        console.warn('[GameViewer] Board init error:', err)
      );
    });
  }

  _buildPlayerBar(player, side) {
    const bar = document.createElement('div');
    bar.className = 'game-board-player';
    bar.dataset.side = side;

    const flag = player?.country ? this._flagEmoji(player.country) : (side === 'white' ? '⬜' : '⬛');
    const title = player?.title
      ? `<span class="title-badge title-${player.title.toLowerCase()}">${player.title}</span> `
      : '';

    bar.innerHTML = `
      <span class="country-flag">${flag}</span>
      ${title}
      <span class="game-board-player-name">${player?.name ?? 'Unknown'}</span>
      <span class="game-board-player-rating">${player?.fide_classical ?? ''}</span>
    `;
    return bar;
  }

  _buildControls() {
    const controls = document.createElement('div');
    controls.className = 'game-controls';

    const btnDef = [
      { id: 'first', icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/></svg>`, label: 'First move', action: () => this._goToMove(-1) },
      { id: 'prev',  icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>`, label: 'Previous move', action: () => this._goToMove(this._moveIdx - 1) },
      { id: 'next',  icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>`, label: 'Next move', action: () => this._goToMove(this._moveIdx + 1) },
      { id: 'last',  icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/></svg>`, label: 'Last move', action: () => this._goToMove(this._moves.length - 1) },
    ];

    for (const b of btnDef) {
      const btn = document.createElement('button');
      btn.className = 'game-control-btn';
      btn.id = `ctrl-${b.id}`;
      btn.setAttribute('aria-label', b.label);
      btn.innerHTML = b.icon;
      btn.addEventListener('click', b.action);
      controls.appendChild(btn);
    }

    this._controlsEl = controls;
    return controls;
  }

  _buildInfoCard(game, white, black) {
    const card = document.createElement('div');
    card.className = 'game-info-header';

    const resultClass = game.result === '1-0' ? 'white-wins' : game.result === '0-1' ? 'black-wins' : 'draw';
    const resultText  = game.result === '*' ? '? – ?' : game.result;

    card.innerHTML = `
      <div class="game-info-result ${resultClass}">${resultText}</div>
      <div class="game-meta-tags">
        ${white?.name ? `<span class="game-meta-tag">⬜ ${white.name}</span>` : ''}
        ${black?.name ? `<span class="game-meta-tag">⬛ ${black.name}</span>` : ''}
      </div>
    `;
    return card;
  }

  _buildMoveList() {
    const card = document.createElement('div');
    card.className = 'move-list-card';

    const title = document.createElement('h3');
    title.className = 'move-list-title';
    title.textContent = 'Moves';
    card.appendChild(title);

    const list = document.createElement('div');
    list.className = 'move-list';
    list.id = 'move-list';
    card.appendChild(list);

    this._moveListEl = list;
    this._populateMoveList();

    return card;
  }

  _populateMoveList() {
    if (!this._moveListEl) return;
    this._moveListEl.innerHTML = '';

    for (let i = 0; i < this._moves.length; i += 2) {
      const moveNum = Math.floor(i / 2) + 1;

      const numSpan = document.createElement('span');
      numSpan.className = 'move-number';
      numSpan.textContent = `${moveNum}.`;
      this._moveListEl.appendChild(numSpan);

      [i, i + 1].forEach(idx => {
        if (idx >= this._moves.length) return;
        const btn = document.createElement('span');
        btn.className = 'move-san';
        btn.textContent = this._moves[idx].san;
        btn.dataset.idx = idx;
        btn.addEventListener('click', () => this._goToMove(idx));
        this._moveListEl.appendChild(btn);
        this._moveListEl.appendChild(document.createTextNode(' '));
      });
    }
  }

  _goToMove(idx) {
    if (!this._chess || !this._Chess || this._moves.length === 0) return;

    idx = Math.max(-1, Math.min(idx, this._moves.length - 1));
    this._moveIdx = idx;

    // Reconstruct board position up to this move index
    const chess = new this._Chess();
    for (let i = 0; i <= idx; i++) {
      chess.move(this._moves[i].san);
    }

    // Update cm-chessboard
    if (this._board) {
      try {
        this._board.setPosition(chess.fen(), true /* animate */);
      } catch (_) { /* ignore */ }
    }

    // Highlight active move in the list
    if (this._moveListEl) {
      this._moveListEl.querySelectorAll('.move-san').forEach(span => {
        span.classList.toggle('active', parseInt(span.dataset.idx) === idx);
      });
      // Scroll active move into view
      const active = this._moveListEl.querySelector('.move-san.active');
      if (active) active.scrollIntoView({ block: 'nearest' });
    }
  }

  async _initBoard(wrap, game) {
    // cm-chessboard v9 is an ES module — import it dynamically at runtime.
    let Chessboard, COLOR;
    try {
      ({ Chessboard, COLOR } = await loadChessboard());
    } catch (err) {
      console.warn('[GameViewer] cm-chessboard failed to load:', err);
      wrap.innerHTML = `<div style="padding:2rem;text-align:center;color:var(--color-text-muted);font-size:var(--font-size-sm)">Board library not loaded.<br>Check your internet connection.</div>`;
      return;
    }

    try {
      this._board = new Chessboard(wrap, {
        position: 'start',
        assetsUrl: 'https://cdn.jsdelivr.net/npm/cm-chessboard@9/assets/',
        style: {
          cssClass: 'default',
          showCoordinates: true,
        },
        orientation: COLOR.white,
      });

      // If no PGN, keep start position; otherwise go to the last move
      if (this._moves.length > 0) {
        this._goToMove(this._moves.length - 1);
      }
    } catch (err) {
      console.warn('[GameViewer] Board init failed:', err);
      wrap.innerHTML = `<div style="padding:2rem;text-align:center;color:var(--color-danger);font-size:var(--font-size-sm)">Board failed to render: ${err.message}</div>`;
    }
  }

  destroy() {
    if (this._board) {
      try { this._board.destroy?.(); } catch (_) { /* ignore */ }
      this._board = null;
    }
    super.destroy();
  }

  _flagEmoji(code) {
    if (!code || code.length !== 2) return '';
    const offset = 0x1F1E6 - 65;
    return String.fromCodePoint(
      code.toUpperCase().charCodeAt(0) + offset,
      code.toUpperCase().charCodeAt(1) + offset
    );
  }
}
