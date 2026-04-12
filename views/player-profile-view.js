// views/player-profile-view.js
// Individual player profile: bio, ratings, tournament history

import { BaseView } from './base-view.js';
import { dataStore } from '../lib/data-store.js';
import { getPlayerProfile, getPlayerStats } from '../lib/chess-com-api.js';

export class PlayerProfileView extends BaseView {
  async render(container, { playerId }) {
    super.render(container, { playerId });

    if (!playerId) {
      container.appendChild(this.createErrorMessage('No player specified.'));
      return;
    }

    const spinner = this.createLoadingSpinner();
    container.appendChild(spinner);

    try {
      const player = await dataStore.getPlayer(playerId);
      if (!player) {
        spinner.remove();
        container.appendChild(this.createErrorMessage('Player not found.'));
        return;
      }

      spinner.remove();

      container.appendChild(this._buildHero(player));

      // Fetch Chess.com live data if username is known (async, non-blocking)
      if (player.chess_com_username) {
        const liveSection = this._buildChessComSection(player.chess_com_username);
        container.appendChild(liveSection);
      }

      container.appendChild(this._buildTournaments(player));

    } catch (err) {
      spinner.remove();
      container.appendChild(this.createErrorMessage(`Failed to load player: ${err.message}`));
    }
  }

  _buildHero(p) {
    const hero = document.createElement('div');
    hero.className = 'profile-hero';

    const flag = p.country ? this._flagEmoji(p.country) : '';
    const titleHTML = p.title
      ? `<span class="title-badge title-${p.title.toLowerCase()}" style="font-size:0.9rem;padding:0.25rem 0.6rem">${p.title}</span>`
      : '';

    const chessComLink = p.chess_com_username
      ? `<a href="https://www.chess.com/member/${encodeURIComponent(p.chess_com_username)}" target="_blank" rel="noopener noreferrer" class="profile-link-btn">Chess.com ↗</a>`
      : '';
    const lichessLink = p.lichess_username
      ? `<a href="https://lichess.org/@/${encodeURIComponent(p.lichess_username)}" target="_blank" rel="noopener noreferrer" class="profile-link-btn">Lichess ↗</a>`
      : '';
    const fideLink = p.fide_id
      ? `<a href="https://ratings.fide.com/profile/${encodeURIComponent(p.fide_id)}" target="_blank" rel="noopener noreferrer" class="profile-link-btn">FIDE ↗</a>`
      : '';

    hero.innerHTML = `
      <div class="profile-hero-body">
        <div class="profile-avatar-wrap">
          <img
            class="profile-avatar"
            src="${p.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(p.name)}&size=200&background=B5894A&color=0D1117`}"
            alt="${p.name} photo"
            onerror="this.src='https://ui-avatars.com/api/?name=${encodeURIComponent(p.name)}&size=200&background=B5894A&color=0D1117'"
          >
          ${p.title ? `<div class="profile-title-overlay">${titleHTML}</div>` : ''}
        </div>
        <div class="profile-info">
          <h1 class="profile-name">${p.name}</h1>
          <div class="profile-country">
            <span class="country-flag">${flag}</span>
            ${p.country ? `<span>${p.country}</span>` : ''}
            ${p.birth_year ? `<span style="color:var(--color-text-muted)">· Born ${p.birth_year}</span>` : ''}
          </div>
          <div class="profile-ratings">
            <div class="profile-rating-item">
              <div class="profile-rating-type">Classical</div>
              <div class="profile-rating-value elo-rating">${p.fide_classical ? `♟ ${p.fide_classical}` : '—'}</div>
            </div>
            <div class="profile-rating-item">
              <div class="profile-rating-type">Rapid</div>
              <div class="profile-rating-value elo-rating">${p.fide_rapid ? `♟ ${p.fide_rapid}` : '—'}</div>
            </div>
            <div class="profile-rating-item">
              <div class="profile-rating-type">Blitz</div>
              <div class="profile-rating-value elo-rating">${p.fide_blitz ? `♟ ${p.fide_blitz}` : '—'}</div>
            </div>
          </div>
          <div class="profile-links">
            ${chessComLink}
            ${lichessLink}
            ${fideLink}
          </div>
        </div>
      </div>
    `;

    return hero;
  }

  _buildChessComSection(username) {
    const section = document.createElement('div');
    section.style.cssText = 'margin:var(--spacing-lg) 0';

    const heading = document.createElement('h2');
    heading.style.cssText = 'font-size:var(--font-size-lg);font-weight:700;margin-bottom:var(--spacing-md)';
    heading.textContent = 'Live Ratings (Chess.com)';
    section.appendChild(heading);

    const spinner = this.createLoadingSpinner();
    section.appendChild(spinner);

    Promise.all([
      getPlayerProfile(username),
      getPlayerStats(username),
    ]).then(([profile, stats]) => {
      spinner.remove();

      // Use Chess.com avatar if available
      const avatar = profile.avatar;
      if (avatar) {
        const img = document.querySelector('.profile-avatar');
        if (img && img.src.includes('ui-avatars.com')) img.src = avatar;
      }

      const rapid  = stats.chess_rapid?.last?.rating;
      const blitz  = stats.chess_blitz?.last?.rating;
      const bullet = stats.chess_bullet?.last?.rating;

      const rapidStats  = stats.chess_rapid?.record;
      const blitzStats  = stats.chess_blitz?.record;

      const ratingBox = (label, rating, record) => {
        if (!rating) return '';
        const total = (record?.win ?? 0) + (record?.draw ?? 0) + (record?.loss ?? 0);
        const winPct = total > 0 ? Math.round((record.win / total) * 100) : null;
        return `
          <div style="background:var(--color-surface-2);border:1px solid var(--color-border);border-radius:var(--radius-md);padding:var(--spacing-md);min-width:120px">
            <div style="font-size:var(--font-size-xs);color:var(--color-text-muted);margin-bottom:4px">${label}</div>
            <div style="font-size:1.5rem;font-weight:700;color:var(--color-primary)">${rating}</div>
            ${record ? `
              <div style="font-size:var(--font-size-xs);margin-top:6px;color:var(--color-text-muted)">
                <span style="color:var(--color-win)">${record.win ?? 0}W</span> &middot;
                <span style="color:var(--color-draw)">${record.draw ?? 0}D</span> &middot;
                <span style="color:var(--color-loss)">${record.loss ?? 0}L</span>
                ${winPct !== null ? `<span style="margin-left:4px">(${winPct}%)</span>` : ''}
              </div>` : ''}
          </div>`;
      };

      const grid = document.createElement('div');
      grid.style.cssText = 'display:flex;flex-wrap:wrap;gap:var(--spacing-md)';
      grid.innerHTML = [
        ratingBox('Rapid', rapid, rapidStats),
        ratingBox('Blitz', blitz, blitzStats),
        ratingBox('Bullet', bullet, null),
      ].join('');
      section.appendChild(grid);

      const link = document.createElement('a');
      link.href = profile.url || `https://www.chess.com/member/${encodeURIComponent(username)}`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.cssText = 'display:inline-block;margin-top:var(--spacing-sm);font-size:var(--font-size-xs);color:var(--color-text-muted)';
      link.textContent = `chess.com/@/${username} ↗`;
      section.appendChild(link);

    }).catch(() => {
      // Silently hide section on error (rate-limit or player not on Chess.com)
      section.style.display = 'none';
    });

    return section;
  }

  _buildTournaments(player) {
    const section = document.createElement('div');
    section.style.marginTop = 'var(--spacing-xl)';

    const title = document.createElement('h2');
    title.style.cssText = 'font-size:var(--font-size-xl);font-weight:700;margin-bottom:var(--spacing-lg)';
    title.textContent = 'Tournament History';
    section.appendChild(title);

    const spinner = this.createLoadingSpinner();
    section.appendChild(spinner);

    // Fetch tournaments this player appears in
    dataStore.getTournaments().then(async allTournaments => {
      // For each tournament, get players and check if this player is included
      const participations = [];
      for (const t of allTournaments) {
        try {
          const tPlayers = await dataStore.getTournamentPlayers(t.id);
          if (tPlayers.some(tp => tp.id === player.id)) {
            participations.push(t);
          }
        } catch { /* skip */ }
      }

      spinner.remove();

      if (participations.length === 0) {
        section.appendChild(this.createEmptyState(
          `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`,
          'No tournament history',
          'This player has not been added to any tournaments yet.'
        ));
        return;
      }

      const list = document.createElement('div');
      list.style.cssText = 'display:flex;flex-direction:column;gap:var(--spacing-sm)';

      for (const t of participations) {
        const row = document.createElement('div');
        row.className = 'card card-clickable';
        row.style.cssText = 'display:flex;align-items:center;gap:var(--spacing-md);padding:var(--spacing-md);cursor:pointer;';
        row.addEventListener('click', () => { window.location.hash = `#/tournament/${t.id}`; });

        const statusBadge = t.status === 'live'
          ? `<span class="badge badge-live">Live</span>`
          : t.status === 'upcoming'
            ? `<span class="badge badge-upcoming">Upcoming</span>`
            : `<span class="badge badge-completed">Completed</span>`;

        row.innerHTML = `
          <div style="flex:1;min-width:0">
            <div style="font-weight:600;font-size:var(--font-size-sm)">${t.name}</div>
            <div style="font-size:var(--font-size-xs);color:var(--color-text-muted)">${t.year}</div>
          </div>
          ${statusBadge}
        `;
        list.appendChild(row);
      }

      section.appendChild(list);
    }).catch(err => {
      spinner.remove();
      section.appendChild(this.createErrorMessage(`Could not load tournaments: ${err.message}`));
    });

    return section;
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
