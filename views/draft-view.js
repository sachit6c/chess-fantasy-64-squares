// views/draft-view.js
// Two-player snake draft interface

import { BaseView } from './base-view.js';
import { dataStore } from '../lib/data-store.js';
import { draftStore } from '../lib/draft-store.js';
import { DEFAULT_DRAFT_CONFIG, DRAFT_STATUS, DRAFT_TYPE_META } from '../lib/draft-config.js';
import { showToast } from '../lib/toast.js';

export class DraftView extends BaseView {
  async render(container, _params) {
    super.render(container, _params);
    this._container = container;

    // Try restoring the last draft
    await draftStore.loadLastDraft();

    if (!draftStore.draft || draftStore.status === DRAFT_STATUS.COMPLETED) {
      this._renderSetup(container);
      return;
    }

    if (draftStore.status === DRAFT_STATUS.SETUP) {
      draftStore.startDraft();
    }

    await this._renderDraft(container);
  }

  // ── Setup form ────────────────────────────────────────────────────────────

  _renderSetup(container) {
    container.innerHTML = '';
    container.appendChild(this.createPageHeader('Fantasy Draft', 'Two players, one device — take turns picking.'));

    const setupPage = document.createElement('div');
    setupPage.className = 'draft-setup-page';

    const card = document.createElement('div');
    card.className = 'draft-setup-card';

    // If last draft was completed, show a note
    if (draftStore.draft && draftStore.status === DRAFT_STATUS.COMPLETED) {
      const note = document.createElement('div');
      note.style.cssText = 'padding:var(--spacing-md);background:var(--color-success-subtle);border:1px solid var(--color-success);border-radius:var(--radius-md);margin-bottom:var(--spacing-lg);font-size:var(--font-size-sm);color:var(--color-success)';
      note.textContent = '🏆 Previous draft completed! Start a new one below.';
      card.appendChild(note);
    }

    const heading = document.createElement('h2');
    heading.style.cssText = 'font-size:var(--font-size-xl);margin-bottom:var(--spacing-xl)';
    heading.textContent = 'New Draft';
    card.appendChild(heading);

    const form = document.createElement('form');
    form.className = 'draft-setup-form';
    form.noValidate = true;

    // Player names
    const playersGroup = document.createElement('div');
    playersGroup.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:var(--spacing-md)';
    ['Your Name', "Opponent's Name"].forEach((placeholder, i) => {
      const group = document.createElement('div');
      group.className = 'form-group';
      group.innerHTML = `
        <label class="form-label" for="player-name-${i}">Player ${i + 1}</label>
        <input class="form-input" id="player-name-${i}" type="text" placeholder="${placeholder}" maxlength="30">
      `;
      playersGroup.appendChild(group);
    });
    form.appendChild(playersGroup);

    // Tournament selector (required)
    const tourGroup = document.createElement('div');
    tourGroup.className = 'form-group';

    const tourLabelRow = document.createElement('div');
    tourLabelRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:var(--spacing-xs)';
    tourLabelRow.innerHTML = `
      <label class="form-label" for="tournament-select" style="margin-bottom:0">Tournament <span style="color:var(--color-danger)">*</span></label>
      <span id="pool-badge" style="font-size:var(--font-size-xs);color:var(--color-text-muted)"></span>
    `;
    tourGroup.appendChild(tourLabelRow);

    const tourSelect = document.createElement('select');
    tourSelect.className = 'form-select';
    tourSelect.id = 'tournament-select';
    tourSelect.required = true;
    tourSelect.innerHTML = `<option value="">— Select a tournament —</option>`;
    tourGroup.appendChild(tourSelect);

    const tourError = document.createElement('div');
    tourError.id = 'tournament-error';
    tourError.style.cssText = 'display:none;font-size:var(--font-size-xs);color:var(--color-danger);margin-top:var(--spacing-xs)';
    tourError.textContent = 'Please select a tournament to draft for.';
    tourGroup.appendChild(tourError);
    form.appendChild(tourGroup);

    // Load tournaments grouped by status
    const poolBadge = tourLabelRow.querySelector('#pool-badge');
    dataStore.getTournaments().then(tournaments => {
      const ORDER = { live: 0, upcoming: 1, completed: 2 };
      const sorted = [...tournaments].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));

      for (const t of sorted) {
        const opt = document.createElement('option');
        opt.value = t.id;
        const statusTag = t.status === 'live' ? ' 🔴 LIVE' : t.status === 'completed' ? ' (completed)' : '';
        opt.textContent = `${t.name} (${t.year})${statusTag}`;
        if (t.status === 'completed') opt.style.color = 'var(--color-text-muted)';
        tourSelect.appendChild(opt);
      }

      // sessionStorage prefill (arriving from "Draft for this tournament" button)
      const prefill = sessionStorage.getItem('draft_prefill_tournament');
      if (prefill) {
        tourSelect.value = prefill;
        sessionStorage.removeItem('draft_prefill_tournament');
        tourSelect.dispatchEvent(new Event('change'));
      }
    }).catch(() => {});

    // Show player count on tournament change and rebuild picks options
    tourSelect.addEventListener('change', () => {
      const id = tourSelect.value;
      tourError.style.display = 'none';
      if (!id) { poolBadge.textContent = ''; return; }
      poolBadge.textContent = 'Loading…';
      dataStore.getTournamentPlayers(id).then(players => {
        poolBadge.textContent = `${players.length} eligible players`;
        poolBadge.style.color = 'var(--color-success)';

        // Rebuild picks select: max = floor(count / 2), default to max
        const maxPicks = Math.max(1, Math.floor(players.length / 2));
        const picksSelect = form.querySelector('#rounds-select');
        picksSelect.innerHTML = '';
        for (let n = 2; n <= maxPicks; n++) {
          const opt = document.createElement('option');
          opt.value = n;
          opt.textContent = `${n} players each`;
          if (n === maxPicks) opt.selected = true;
          picksSelect.appendChild(opt);
        }
      }).catch(() => { poolBadge.textContent = ''; });
    });

    // Picks per player (options rebuilt dynamically when a tournament is picked)
    const roundsGroup = document.createElement('div');
    roundsGroup.className = 'form-group';
    roundsGroup.innerHTML = `
      <label class="form-label" for="rounds-select">Picks per player</label>
      <select class="form-select" id="rounds-select">
        <option value="4">4 players each</option>
      </select>
    `;
    form.appendChild(roundsGroup);

    // Draft type selector
    const dtGroup = document.createElement('div');
    dtGroup.className = 'form-group';
    const dtLabel = document.createElement('label');
    dtLabel.className = 'form-label';
    dtLabel.htmlFor = 'draft-type-select';
    dtLabel.textContent = 'Draft Style';

    const dtSelect = document.createElement('select');
    dtSelect.className = 'form-select';
    dtSelect.id = 'draft-type-select';
    for (const [key, meta] of Object.entries(DRAFT_TYPE_META)) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = meta.label;
      dtSelect.appendChild(opt);
    }

    const dtDesc = document.createElement('div');
    dtDesc.style.cssText = 'font-size:var(--font-size-xs);color:var(--color-text-muted);margin-top:var(--spacing-xs)';
    dtDesc.textContent = DRAFT_TYPE_META['snake'].description;
    dtSelect.addEventListener('change', () => {
      dtDesc.textContent = DRAFT_TYPE_META[dtSelect.value]?.description ?? '';
    });

    dtGroup.appendChild(dtLabel);
    dtGroup.appendChild(dtSelect);
    dtGroup.appendChild(dtDesc);
    form.appendChild(dtGroup);

    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.className = 'btn btn-primary';
    submitBtn.style.cssText = 'width:100%;padding:0.75rem;font-size:var(--font-size-base)';
    submitBtn.textContent = 'Start Draft';
    form.appendChild(submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const tournamentId = tourSelect.value || null;
      if (!tournamentId) {
        tourError.style.display = 'block';
        tourSelect.focus();
        return;
      }

      const names = [0, 1].map(i => {
        const n = form.querySelector(`#player-name-${i}`)?.value?.trim();
        return n || (i === 0 ? 'Player 1' : 'Player 2');
      });
      const numRounds  = parseInt(form.querySelector('#rounds-select').value, 10);
      const draftType  = form.querySelector('#draft-type-select').value;
      const config = { ...DEFAULT_DRAFT_CONFIG, numRounds, draftType };
      if (draftType === 'random_snake') {
        config.pickOrderSeed = Math.floor(Math.random() * 2);
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating draft…';

      try {
        // Fetch tournament pool to scope the draft
        const poolPlayers = await dataStore.getTournamentPlayers(tournamentId);
        const poolPlayerIds = poolPlayers.map(p => p.id);

        if (poolPlayerIds.length === 0) {
          showToast('No players found in this tournament yet.', 'error');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Start Draft';
          return;
        }

        if (numRounds * 2 > poolPlayerIds.length) {
          showToast(`Only ${poolPlayerIds.length} players in this tournament — max ${Math.floor(poolPlayerIds.length / 2)} picks per player.`, 'error');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Start Draft';
          return;
        }

        await draftStore.createDraft(
          config,
          [{ name: names[0] }, { name: names[1] }],
          tournamentId,
          poolPlayerIds
        );
        await draftStore.startDraft();
        await this._renderDraft(container);
      } catch (err) {
        showToast(`Draft start failed: ${err.message}`, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Start Draft';
      }
    });

    card.appendChild(form);
    setupPage.appendChild(card);
    container.appendChild(setupPage);
  }

  // ── Active draft ──────────────────────────────────────────────────────────

  async _renderDraft(container) {
    container.innerHTML = '';

    try {
      // Only load players who are in this tournament (not the full 2500-player roster)
      const tournamentId = draftStore.draft?.tournament_id;
      if (tournamentId) {
        this._players = await dataStore.getTournamentPlayers(tournamentId);
        this._tournament = await dataStore.getTournament(tournamentId);
      } else {
        this._players = await dataStore.getPlayers();
        this._tournament = null;
      }
    } catch (err) {
      container.appendChild(this.createErrorMessage(`Could not load player pool: ${err.message}`));
      return;
    }

    // Status bar
    container.appendChild(this._buildStatusBar());

    // Layout
    const layout = document.createElement('div');
    layout.className = 'draft-layout';
    container.appendChild(layout);

    // Player pool (left)
    this._poolSection = document.createElement('div');
    this._poolSection.className = 'draft-pool-section';
    layout.appendChild(this._poolSection);
    this._renderPool();

    // Rosters (right)
    this._rosterSection = document.createElement('div');
    this._rosterSection.className = 'draft-rosters';
    layout.appendChild(this._rosterSection);
    this._renderRosters();
  }

  _buildStatusBar() {
    const bar = document.createElement('div');
    bar.className = 'draft-status-bar';
    this._statusBar = bar;
    this._updateStatusBar();
    return bar;
  }

  _updateStatusBar() {
    if (!this._statusBar) return;
    const isComplete = draftStore.status === DRAFT_STATUS.COMPLETED;
    this._statusBar.classList.toggle('is-complete', isComplete);
    const picksLeft = (draftStore.config.numRounds * 2) - draftStore.currentPickIndex;
    const currentName = draftStore.currentPlayerName ?? '';
    // Player 1 = white pawns (♙), Player 2 = black pawns (♟)
    const pieceIcon = draftStore.currentPlayerIndex === 0 ? '♙' : '♟';

    this._statusBar.innerHTML = `
      <div>
        <div class="draft-turn-indicator">
          ${draftStore.status === DRAFT_STATUS.COMPLETED
            ? '<span style="font-size:1.4rem;margin-right:0.4rem">♔</span> The board is set. Let the games begin.'
            : `<span style="font-size:1.1rem;margin-right:0.3rem;opacity:0.8">${pieceIcon}</span><span>${currentName}</span>'s move — pick your piece`
          }
        </div>
        <div class="draft-pick-counter">Pick ${draftStore.currentPickIndex + 1} of ${draftStore.config.numRounds * 2}</div>
      </div>
      <div style="display:flex;gap:var(--spacing-sm)">
        ${draftStore.status !== DRAFT_STATUS.COMPLETED ? `
          <button class="btn btn-ghost" id="draft-undo-btn" style="font-size:var(--font-size-sm)">↩ Take Back</button>
        ` : `
          <a href="#/teams" class="btn btn-primary">View Lineups</a>
          <button class="btn btn-secondary" id="draft-reset-btn" style="font-size:var(--font-size-sm)">Reset Board</button>
        `}
      </div>
    `;

    const undoBtn = this._statusBar.querySelector('#draft-undo-btn');
    if (undoBtn) {
      undoBtn.disabled = draftStore.picks.length === 0;
      undoBtn.addEventListener('click', async () => {
        await draftStore.undoLastPick();
        this._refreshDraft();
      });
    }

    const resetBtn = this._statusBar.querySelector('#draft-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        this._renderSetup(this._container);
      });
    }
  }

  _renderPool() {
    this._poolSection.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'draft-pool-header';

    // Tournament + count label
    const poolLabel = document.createElement('div');
    poolLabel.style.cssText = 'font-size:var(--font-size-xs);color:var(--color-text-muted);margin-bottom:var(--spacing-xs)';
    const available = this._players.filter(p => !draftStore.picks.some(pick => pick.playerId === p.id)).length;
    poolLabel.textContent = this._tournament
      ? `${this._tournament.name} · ${available} of ${this._players.length} available`
      : `${available} of ${this._players.length} players available`;
    this._poolLabelEl = poolLabel;
    header.appendChild(poolLabel);

    const searchWrap = document.createElement('div');
    searchWrap.className = 'search-input-wrap';
    searchWrap.style.cssText = 'flex:1;max-width:280px';
    searchWrap.innerHTML = `
      <svg class="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input class="search-input" type="search" placeholder="Filter players…" aria-label="Filter draft pool">
    `;
    this._poolSearch = searchWrap.querySelector('input');
    this._poolSearch.addEventListener('input', () => this._renderPoolList());
    header.appendChild(searchWrap);

    this._poolSection.appendChild(header);

    this._poolListEl = document.createElement('div');
    this._poolListEl.className = 'draft-pool-list';
    this._poolSection.appendChild(this._poolListEl);

    this._renderPoolList();
  }

  _renderPoolList() {
    if (!this._poolListEl) return;
    this._poolListEl.innerHTML = '';

    const drafted = new Set(draftStore.picks.map(p => p.playerId));
    const query = (this._poolSearch?.value ?? '').toLowerCase();
    const isDraftDone = draftStore.status === DRAFT_STATUS.COMPLETED;

    let filtered = this._players;
    if (query) filtered = filtered.filter(p => p.name.toLowerCase().includes(query));

    // Sort: available first, then drafted
    filtered.sort((a, b) => {
      const aDrafted = drafted.has(a.id);
      const bDrafted = drafted.has(b.id);
      if (aDrafted !== bDrafted) return aDrafted ? 1 : -1;
      return (b.fide_classical ?? 0) - (a.fide_classical ?? 0);
    });

    for (const player of filtered) {
      const row = document.createElement('div');
      const isDrafted = drafted.has(player.id);
      row.className = `draft-player-row${isDrafted ? ' drafted' : ''}`;

      const titleBadge = player.title
        ? `<span class="title-badge title-${player.title.toLowerCase()}" style="font-size:0.6rem">${player.title}</span>`
        : '';
      const flag = player.country ? this._flagEmoji(player.country) : '';

      const seedLabel = player.seed != null ? `<span style="color:var(--color-text-muted);font-size:0.65rem">#${player.seed}</span>` : '';

      row.innerHTML = `
        <img class="avatar avatar-sm" src="${player.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(player.name)}&size=64&background=B5894A&color=0D1117`}"
          alt="" loading="lazy" onerror="this.src='https://ui-avatars.com/api/?name=${encodeURIComponent(player.name)}&size=64&background=B5894A&color=0D1117'">
        <div class="draft-player-info">
          <div class="draft-player-name">${player.name}</div>
          <div class="draft-player-meta">
            ${titleBadge}
            ${flag}
            ${seedLabel}
            ${player.fide_classical ? `<span class="elo-rating">♟ ${player.fide_classical}</span>` : ''}
          </div>
        </div>
        <span class="draft-player-rating">${isDrafted ? '✓' : ''}</span>
        ${!isDrafted && !isDraftDone ? `<button class="btn btn-primary draft-pick-btn" data-id="${player.id}">Pick</button>` : ''}
      `;

      if (!isDrafted && !isDraftDone) {
        const pickBtn = row.querySelector('.draft-pick-btn');
        pickBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          await this._makePick(player.id, player.name);
        });
        row.style.cursor = 'pointer';
        row.addEventListener('click', () => this._makePick(player.id, player.name));
      }

      this._poolListEl.appendChild(row);
    }
  }

  _renderRosters() {
    if (!this._rosterSection) return;
    this._rosterSection.innerHTML = '';

    const rosters = draftStore.rosters;
    const playerMap = new Map(this._players.map(p => [p.id, p]));
    const currentIdx = draftStore.currentPlayerIndex;

    ['player1', 'player2'].forEach((key, i) => {
      const name = i === 0 ? draftStore.draft.player1_name : draftStore.draft.player2_name;
      const isTurn = currentIdx === i && draftStore.status === DRAFT_STATUS.IN_PROGRESS;

      const card = document.createElement('div');
      card.className = `roster-card${isTurn ? ' is-turn' : ''}`;

      const header = document.createElement('div');
      header.className = 'roster-card-header';
      header.innerHTML = `
        <h3 class="roster-player-name">${name}</h3>
        <span class="roster-pick-count">${(rosters[key] ?? []).length} / ${draftStore.config.numRounds} picked</span>
      `;
      card.appendChild(header);

      const list = document.createElement('div');
      list.className = 'roster-list';

      const picks = rosters[key] ?? [];
      for (let s = 0; s < draftStore.config.numRounds; s++) {
        const playerId = picks[s];
        if (playerId) {
          const p = playerMap.get(playerId);
          const item = document.createElement('div');
          item.className = 'roster-item';
          item.innerHTML = `
            <img class="avatar avatar-sm" src="${p?.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(p?.name || '?')}&size=64&background=B5894A&color=0D1117`}" alt="">
            <span class="roster-item-name">${p?.name ?? playerId}</span>
          `;
          list.appendChild(item);
        } else {
          const empty = document.createElement('div');
          empty.className = 'roster-empty-slot';
          empty.innerHTML = `<span>Slot ${s + 1}</span><span class="slot-ghost-piece">♟</span>`;
          list.appendChild(empty);
        }
      }

      card.appendChild(list);
      this._rosterSection.appendChild(card);
    });
  }

  async _makePick(playerId, playerName) {
    const result = await draftStore.makePick(playerId);
    if (!result.success) {
      showToast(result.error, 'error');
      return;
    }

    const pickerName = draftStore.draft[result.pick.fantasyPlayer === 'player1' ? 'player1_name' : 'player2_name'];

    if (draftStore.status === DRAFT_STATUS.COMPLETED) {
      showToast(`✓ ${pickerName} picked ${playerName} — Draft complete! 🏆`, 'success', 3000);
    } else {
      const nextName = draftStore.currentPlayerName;
      showToast(`✓ ${pickerName} picked ${playerName} — Pass to ${nextName} →`, 'success', 3000);
    }

    this._refreshDraft();
  }

  _refreshDraft() {
    this._updateStatusBar();
    // Update pool availability label
    if (this._poolLabelEl) {
      const available = this._players.filter(p => !draftStore.picks.some(pick => pick.playerId === p.id)).length;
      this._poolLabelEl.textContent = this._tournament
        ? `${this._tournament.name} · ${available} of ${this._players.length} available`
        : `${available} of ${this._players.length} players available`;
    }
    this._renderPoolList();
    this._renderRosters();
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
