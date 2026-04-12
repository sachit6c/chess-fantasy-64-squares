// views/tournaments-view.js
// Tournament list with live/upcoming/completed grouping

import { BaseView } from './base-view.js';
import { dataStore } from '../lib/data-store.js';

const CATEGORY_LABELS = {
  'world-championship': '🌍 World Championship',
  'candidates':         '🎯 Candidates',
  'gct':                '🏆 Grand Chess Tour',
  'olympiad':           '🌐 Olympiad',
  'other':              '📅 Other Events',
};

export class TournamentsView extends BaseView {
  async render(container, _params) {
    super.render(container, _params);

    container.appendChild(this.createPageHeader(
      'Tournaments',
      'From Candidates to classical supertournaments — every elite event in one place.'
    ));

    // Filter bar
    const filterBar = this._buildFilterBar();
    container.appendChild(filterBar);

    // List container
    this._listWrap = document.createElement('div');
    container.appendChild(this._listWrap);

    this._listWrap.appendChild(this.createLoadingSpinner());

    try {
      this._tournaments = await dataStore.getTournaments();
      this._activeFilter = 'all';
      this._render();
    } catch (err) {
      this._listWrap.innerHTML = '';
      this._listWrap.appendChild(this.createErrorMessage(`Could not load tournaments: ${err.message}`));
    }
  }

  _buildFilterBar() {
    const bar = document.createElement('div');
    bar.className = 'filter-bar';

    const filters = [
      { id: 'all',       label: 'All' },
      { id: 'live',      label: '⬤ Live' },
      { id: 'upcoming',  label: 'Upcoming' },
      { id: 'completed', label: 'Completed' },
    ];

    this._filterBtns = [];
    for (const f of filters) {
      const btn = document.createElement('button');
      btn.className = `filter-chip${f.id === 'all' ? ' active' : ''}`;
      btn.textContent = f.label;
      btn.dataset.filter = f.id;
      btn.addEventListener('click', () => {
        this._activeFilter = f.id;
        this._filterBtns.forEach(b => b.classList.toggle('active', b.dataset.filter === f.id));
        this._render();
      });
      this._filterBtns.push(btn);
      bar.appendChild(btn);
    }

    return bar;
  }

  _render() {
    this._listWrap.innerHTML = '';

    let filtered = this._tournaments;
    if (this._activeFilter !== 'all') {
      filtered = filtered.filter(t => t.status === this._activeFilter);
    }

    if (filtered.length === 0) {
      this._listWrap.appendChild(this.createEmptyState(
        `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2" width="20" height="20" rx="2"/><rect x="8" y="8" width="4" height="4" fill="currentColor" opacity="0.35"/><rect x="14" y="14" width="4" height="4" fill="currentColor" opacity="0.35"/></svg>`,
        'No boards scheduled',
        'Try a different filter or check back before the next round.',
      ));
      return;
    }

    // Group by category, then sort within each category by year DESC, then status
    const STATUS_ORDER = { live: 0, upcoming: 1, completed: 2 };
    const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS); // world-championship, candidates, gct, olympiad, other

    const categoryMap = new Map();
    for (const t of filtered) {
      const cat = t.category || 'other';
      if (!categoryMap.has(cat)) categoryMap.set(cat, []);
      categoryMap.get(cat).push(t);
    }

    // Sort items within each category: year DESC, then status order
    for (const items of categoryMap.values()) {
      items.sort((a, b) => {
        const yearDiff = (b.year ?? 0) - (a.year ?? 0);
        if (yearDiff !== 0) return yearDiff;
        return (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
      });
    }

    // Render categories in defined order
    for (const cat of CATEGORY_ORDER) {
      const items = categoryMap.get(cat);
      if (!items || items.length === 0) continue;

      const section = document.createElement('div');
      section.className = 'tournaments-group';

      const title = document.createElement('div');
      title.className = 'tournaments-group-title';
      title.textContent = CATEGORY_LABELS[cat];
      section.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'tournaments-grid';

      for (const t of items) {
        grid.appendChild(this._buildCard(t));
      }

      section.appendChild(grid);
      this._listWrap.appendChild(section);
    }

    // Render any unknown categories not in CATEGORY_ORDER
    for (const [cat, items] of categoryMap.entries()) {
      if (CATEGORY_ORDER.includes(cat) || !items.length) continue;
      const section = document.createElement('div');
      section.className = 'tournaments-group';
      const title = document.createElement('div');
      title.className = 'tournaments-group-title';
      title.textContent = cat;
      section.appendChild(title);
      const grid = document.createElement('div');
      grid.className = 'tournaments-grid';
      for (const t of items) grid.appendChild(this._buildCard(t));
      section.appendChild(grid);
      this._listWrap.appendChild(section);
    }
  }

  _buildCard(t) {
    const card = document.createElement('div');
    card.className = 'tournament-card';
    card.addEventListener('click', () => { window.location.hash = `#/tournament/${t.id}`; });

    const progress = t.total_rounds > 0
      ? Math.round((t.current_round / t.total_rounds) * 100)
      : 0;

    const statusBadge = t.status === 'live'
      ? `<span class="badge badge-live">Live</span>`
      : t.status === 'upcoming'
        ? `<span class="badge badge-upcoming">Upcoming</span>`
        : `<span class="badge badge-completed">Completed</span>`;

    const dateStr = t.start_date
      ? new Date(t.start_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      : '';

    card.innerHTML = `
      <div class="tournament-card-header">
        <h3 class="tournament-name">${t.name}</h3>
        ${statusBadge}
      </div>
      <div class="tournament-meta">
        ${t.year ? `<span class="tournament-meta-item" style="font-weight:600;color:var(--color-text-primary)">${t.year}</span>` : ''}
        ${dateStr ? `<span class="tournament-meta-item">📅 ${dateStr}</span>` : ''}
        ${t.location ? `<span class="tournament-meta-item">📍 ${t.location}</span>` : ''}
        ${t.type ? `<span class="tournament-meta-item">⚙️ ${t.type}</span>` : ''}
      </div>
      ${t.status === 'live' && t.total_rounds > 0 ? `
        <div class="tournament-progress">
          <div class="progress-label">
            <span>Round ${t.current_round} of ${t.total_rounds}</span>
            <span>${progress}%</span>
          </div>
          <div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:${progress}%"></div></div>
        </div>
      ` : ''}
      <div class="tournament-card-actions">
        <a class="btn btn-ghost tournament-draft-btn" href="#/draft" style="font-size:var(--font-size-xs);padding:0.25rem 0.625rem">♟ Draft</a>
      </div>
    `;

    // Wire up the draft button: prefill tournament and stop card navigation
    const draftBtn = card.querySelector('.tournament-draft-btn');
    draftBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      sessionStorage.setItem('draft_prefill_tournament', t.id);
    });

    return card;
  }
}
