// views/home-view.js
// Landing / dashboard view

import { BaseView } from './base-view.js';
import { dataStore } from '../lib/data-store.js';
import { DRAFT_STATUS } from '../lib/draft-config.js';
import { draftStore } from '../lib/draft-store.js';

export class HomeView extends BaseView {
  async render(container, _params) {
    super.render(container, _params);

    // Hero banner
    const hero = this._buildHero();
    container.appendChild(hero);

    // Stats row placeholder (updates after data loads)
    const statsWrap = document.createElement('div');
    statsWrap.className = 'grid-4';
    statsWrap.style.marginBottom = 'var(--spacing-xl)';
    container.appendChild(statsWrap);

    // Sections: live/upcoming tournaments, quick-start draft
    const sections = document.createElement('div');
    sections.className = 'grid-2';
    sections.style.alignItems = 'start';
    container.appendChild(sections);

    // Load data asynchronously
    this._loadDashboard(statsWrap, sections);
  }

  _buildHero() {
    const hero = document.createElement('div');
    hero.style.cssText = `
      background: linear-gradient(135deg, var(--color-bg-card), var(--color-bg-secondary));
      border: 1px solid var(--color-border);
      border-radius: var(--radius-xl);
      padding: var(--spacing-xxl) var(--spacing-xl);
      margin-bottom: var(--spacing-xl);
      text-align: center;
      position: relative;
      overflow: hidden;
    `;
    hero.classList.add('chess-board-bg');
    hero.innerHTML = `
      <div style="font-size:3.5rem;margin-bottom:var(--spacing-md);line-height:1" aria-hidden="true">♟</div>
      <h1 style="font-family:var(--font-family-display);font-size:var(--font-size-display);font-weight:800;letter-spacing:-0.02em;color:var(--color-text-primary);margin-bottom:var(--spacing-sm)">
        64Squares
      </h1>
      <p style="font-size:var(--font-size-lg);color:var(--color-text-secondary);margin-bottom:var(--spacing-xl);max-width:480px;margin-left:auto;margin-right:auto">
        Draft your grandmasters, track elite tournaments live, and outsmart your rivals.
      </p>
      <div style="display:flex;gap:var(--spacing-md);justify-content:center;flex-wrap:wrap">
        <a href="#/draft"       class="btn btn-primary"    style="padding:0.625rem 1.5rem;font-size:var(--font-size-base)">Open the Season</a>
        <a href="#/tournaments" class="btn btn-secondary"  style="padding:0.625rem 1.5rem;font-size:var(--font-size-base)">View Boards</a>
      </div>
    `;
    return hero;
  }

  async _loadDashboard(statsWrap, sections) {
    try {
      const [tournaments, players] = await Promise.all([
        dataStore.getTournaments(),
        dataStore.getPlayers(),
      ]);

      // Stat cards
      const live      = tournaments.filter(t => t.status === 'live').length;
      const upcoming  = tournaments.filter(t => t.status === 'upcoming').length;
      const completed = tournaments.filter(t => t.status === 'completed').length;

      const stats = [
        { label: 'Live Boards',   value: live,                 sub: 'in play',          color: 'var(--color-danger)' },
        { label: 'Upcoming',      value: upcoming,             sub: 'on the calendar',  color: 'var(--color-info)' },
        { label: 'Concluded',     value: completed,            sub: 'tournaments',      color: 'var(--color-text-muted)' },
        { label: 'GMs & IMs',     value: players.length,       sub: 'ranked players',   color: 'var(--color-primary)' },
      ];

      statsWrap.innerHTML = '';
      for (const s of stats) {
        const card = document.createElement('div');
        card.className = 'stat-card';
        card.innerHTML = `
          <div class="stat-label">${s.label}</div>
          <div class="stat-value" style="color:${s.color}">${s.value}</div>
          <div class="stat-sub">${s.sub}</div>
        `;
        statsWrap.appendChild(card);
      }

      // Left: live/upcoming tournaments
      const tournamentSection = this._buildTournamentSection(tournaments);
      sections.appendChild(tournamentSection);

      // Right: draft CTA or current draft status
      const draftSection = await this._buildDraftSection();
      sections.appendChild(draftSection);

    } catch (err) {
      statsWrap.innerHTML = '';
      const errEl = this.createErrorMessage(`Failed to load dashboard: ${err.message}`);
      statsWrap.appendChild(errEl);
    }
  }

  _buildTournamentSection(tournaments) {
    const wrap = document.createElement('div');

    const header = document.createElement('div');
    header.className = 'section-header';
    header.innerHTML = `
      <h2 class="section-title" style="margin-bottom:0">Active Boards</h2>
      <a href="#/tournaments" class="btn btn-ghost" style="font-size:var(--font-size-sm)">View all →</a>
    `;
    wrap.appendChild(header);

    const STATUS_ORDER = { live: 0, upcoming: 1 };
    const active = tournaments
      .filter(t => t.status === 'live' || t.status === 'upcoming')
      .sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9))
      .slice(0, 4);

    if (active.length === 0) {
      wrap.appendChild(this.createEmptyState(
        `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`,
        'No boards are live right now',
        'Check back before the next round.',
        { label: 'Browse All', href: '#/tournaments' }
      ));
      return wrap;
    }

    const list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:var(--spacing-sm)';

    for (const t of active) {
      const card = document.createElement('div');
      card.className = 'card card-clickable';
      card.style.cssText = 'padding:var(--spacing-md);display:flex;align-items:center;gap:var(--spacing-md);cursor:pointer;';
      card.addEventListener('click', () => { window.location.hash = `#/tournament/${t.id}`; });

      const statusBadge = t.status === 'live'
        ? `<span class="badge badge-live">Live</span>`
        : `<span class="badge badge-upcoming">Upcoming</span>`;

      card.innerHTML = `
        <div style="flex:1;min-width:0">
          <div style="font-weight:600;font-size:var(--font-size-sm);color:var(--color-text-primary);margin-bottom:2px">${t.name}</div>
          <div style="font-size:var(--font-size-xs);color:var(--color-text-muted)">${t.year} · ${t.category ?? ''}</div>
        </div>
        ${statusBadge}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--color-text-muted);flex-shrink:0"><polyline points="9 18 15 12 9 6"/></svg>
      `;
      list.appendChild(card);
    }

    wrap.appendChild(list);
    return wrap;
  }

  async _buildDraftSection() {
    const wrap = document.createElement('div');

    const header = document.createElement('div');
    header.className = 'section-header';
    header.innerHTML = `<h2 class="section-title" style="margin-bottom:0">Fantasy Draft</h2>`;
    wrap.appendChild(header);

    // Try to load last draft
    try {
      await draftStore.loadLastDraft();
    } catch (_) { /* no prior session */ }

    const card = document.createElement('div');
    card.className = 'card';
    card.style.textAlign = 'center';

    if (draftStore.draft && draftStore.status !== null) {
      // Show existing draft status
      const status = draftStore.status;
      const emoji = status === DRAFT_STATUS.COMPLETED ? '♔' : status === DRAFT_STATUS.IN_PROGRESS ? '♞' : '♟';
      const label = status === DRAFT_STATUS.COMPLETED ? 'The board is set' : status === DRAFT_STATUS.IN_PROGRESS ? 'Draft In Progress' : 'Draft Ready';

      card.innerHTML = `
        <div style="font-size:2rem;margin-bottom:var(--spacing-sm)">${emoji}</div>
        <h3 style="font-size:var(--font-size-lg);margin-bottom:var(--spacing-xs)">${label}</h3>
        <p style="font-size:var(--font-size-sm);margin-bottom:var(--spacing-lg)">
          ${draftStore.draft.player1_name} vs ${draftStore.draft.player2_name}
        </p>
        <div style="display:flex;gap:var(--spacing-sm);justify-content:center;flex-wrap:wrap">
          <a href="#/draft" class="btn btn-primary">Continue Draft</a>
          <a href="#/teams" class="btn btn-secondary">View Lineups</a>
        </div>
      `;
    } else {
      card.innerHTML = `
        <div style="font-size:2rem;margin-bottom:var(--spacing-sm)">♞</div>
        <h3 style="font-size:var(--font-size-lg);margin-bottom:var(--spacing-xs)">Open the Season</h3>
        <p style="font-size:var(--font-size-sm);margin-bottom:var(--spacing-lg);max-width:240px;margin-left:auto;margin-right:auto">
          Pick your squad of elite grandmasters in a two-player snake draft.
        </p>
        <a href="#/draft" class="btn btn-primary">Draft Now</a>
      `;
    }

    wrap.appendChild(card);
    return wrap;
  }
}
