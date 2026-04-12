// views/players-list-view.js
// 2700chess-style live rating list

import { BaseView } from './base-view.js';
import { dataStore } from '../lib/data-store.js';

const RATING_THRESHOLD = 2700;

export class PlayersListView extends BaseView {
  async render(container, _params) {
    super.render(container, _params);

    container.appendChild(this.createPageHeader(
      'Live Rating List',
      'Classical ratings · FIDE · Sorted by rating'
    ));

    // Controls row
    const controls = document.createElement('div');
    controls.className = 'players-list-controls';

    // Search
    const searchWrap = document.createElement('div');
    searchWrap.className = 'search-input-wrap';
    searchWrap.style.maxWidth = '260px';
    searchWrap.innerHTML = `
      <svg class="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input class="search-input" type="search" placeholder="Search players…" aria-label="Search players">
    `;
    this._searchInput = searchWrap.querySelector('input');
    this._searchInput.addEventListener('input', () => this._render());
    controls.appendChild(searchWrap);

    // Show-all toggle
    const toggleWrap = document.createElement('label');
    toggleWrap.className = 'rt-show-all-label';
    toggleWrap.innerHTML = `
      <input type="checkbox" class="rt-show-all-checkbox">
      <span>Show all players</span>
    `;
    this._showAll = false;
    this._checkbox = toggleWrap.querySelector('input');
    this._checkbox.addEventListener('change', () => {
      this._showAll = this._checkbox.checked;
      this._render();
    });
    controls.appendChild(toggleWrap);

    container.appendChild(controls);

    this._tableWrap = document.createElement('div');
    container.appendChild(this._tableWrap);
    this._tableWrap.appendChild(this.createLoadingSpinner());

    try {
      this._players = await dataStore.getPlayers();
      this._render();
    } catch (err) {
      this._tableWrap.innerHTML = '';
      this._tableWrap.appendChild(this.createErrorMessage(`Could not load players: ${err.message}`));
    }
  }

  _render() {
    this._tableWrap.innerHTML = '';

    const query = (this._searchInput?.value ?? '').toLowerCase().trim();

    let players = [...this._players].sort((a, b) =>
      (b.fide_classical ?? 0) - (a.fide_classical ?? 0)
    );

    if (!this._showAll) {
      players = players.filter(p => (p.fide_classical ?? 0) >= RATING_THRESHOLD);
    }

    if (query) {
      players = players.filter(p => p.name?.toLowerCase().includes(query));
    }

    if (players.length === 0) {
      this._tableWrap.appendChild(this.createEmptyState(
        `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4m6-3 2 2-4 4"/></svg>`,
        'No players found',
        query ? `No results for "${query}".` : `No players rated ${RATING_THRESHOLD}+.`
      ));
      return;
    }

    const tableWrap = document.createElement('div');
    tableWrap.className = 'rating-table-wrap';

    const table = document.createElement('table');
    table.className = 'rating-table';
    table.innerHTML = `
      <thead>
        <tr>
          <th class="rt-rank">#</th>
          <th class="rt-name-col">Name</th>
          <th class="rt-country"></th>
          <th class="rt-rating rt-classical">Classical</th>
          <th class="rt-rating rt-rapid">Rapid</th>
          <th class="rt-rating rt-blitz">Blitz</th>
        </tr>
      </thead>
    `;

    const tbody = document.createElement('tbody');
    players.forEach((p, i) => {
      const tr = document.createElement('tr');
      tr.className = 'rt-player-row';
      tr.addEventListener('click', () => { window.location.hash = `#/player/${p.id}`; });

      const titleBadge = p.title
        ? `<span class="rt-title-badge rt-title-${p.title.toLowerCase()}">${p.title}</span>`
        : '';
      const flag = this._flagEmoji(p.country);
      const avatar = p.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(p.name)}&size=48&background=B5894A&color=0D1117`;

      tr.innerHTML = `
        <td class="rt-rank">${i + 1}</td>
        <td class="rt-name-col">
          <div class="rt-name-inner">
            <img class="rt-avatar" src="${avatar}" alt="" loading="lazy"
              onerror="this.src='https://ui-avatars.com/api/?name=${encodeURIComponent(p.name)}&size=48&background=B5894A&color=0D1117'">
            ${titleBadge}
            <span class="rt-player-name">${p.name}</span>
          </div>
        </td>
        <td class="rt-country">${flag}</td>
        <td class="rt-rating rt-classical">${this._ratingCell(p.fide_classical)}</td>
        <td class="rt-rating rt-rapid">${this._ratingCell(p.fide_rapid)}</td>
        <td class="rt-rating rt-blitz">${this._ratingCell(p.fide_blitz)}</td>
      `;
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    tableWrap.appendChild(table);

    const footer = document.createElement('div');
    footer.className = 'rt-footer';
    footer.textContent = `${players.length} player${players.length !== 1 ? 's' : ''}${!this._showAll ? ` rated ${RATING_THRESHOLD}+` : ''}`;
    tableWrap.appendChild(footer);

    this._tableWrap.appendChild(tableWrap);
  }

  _ratingCell(rating) {
    if (!rating) return `<span class="rt-no-rating">—</span>`;
    return `<span class="rt-rating-value">${rating}</span>`;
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
