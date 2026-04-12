// views/tournament-detail-view.js
// Full tournament page: hero, standings, round-by-round games, live polling

import { BaseView } from './base-view.js';
import { dataStore } from '../lib/data-store.js';
import { syncAllRounds } from '../lib/live-sync.js';
import { getBroadcastTournament } from '../lib/lichess-api.js';
import { showToast } from '../lib/toast.js';

export class TournamentDetailView extends BaseView {
  constructor() {
    super();
    this._liveSync = null;
    this._standingsGen = 0;
  }

  async render(container, { tournamentId }) {
    super.render(container, { tournamentId });
    this._tournamentId = tournamentId;

    if (!tournamentId) {
      container.appendChild(this.createErrorMessage('No tournament specified.'));
      return;
    }

    const spinner = this.createLoadingSpinner();
    container.appendChild(spinner);

    try {
      const [tournament, rounds, players] = await Promise.all([
        dataStore.getTournament(tournamentId),
        dataStore.getRounds(tournamentId),
        dataStore.getTournamentPlayers(tournamentId),
      ]);

      if (!tournament) {
        container.appendChild(this.createErrorMessage('Tournament not found.'));
        return;
      }

      spinner.remove();

      // Build UI
      const hero = this._buildHero(tournament, players);
      container.appendChild(hero);

      // Update the COMPLETED counter from actual game data (round status may be stale)
      Promise.all(rounds.map(r => dataStore.getGames(r.id))).then(gamesByRound => {
        const completedCount = gamesByRound.filter(games =>
          games.length > 0 && games.every(g => g.result && g.result !== '*')
        ).length;
        const el = document.getElementById('completed-rounds-count');
        if (el) el.textContent = completedCount;
      });

      // Tabs: Standings | Games
      const tabsWrap = document.createElement('div');
      container.appendChild(tabsWrap);
      this._buildTabs(tabsWrap, tournament, rounds, players);

      // Start live sync if live tournament has a Lichess broadcast ID and rounds
      if (tournament.status === 'live' && tournament.lichess_broadcast_id && rounds.length > 0) {
        this._startLiveSync(tournament, rounds);
      }

    } catch (err) {
      spinner.remove();
      container.appendChild(this.createErrorMessage(`Failed to load tournament: ${err.message}`));
    }
  }

  _buildHero(tournament, players) {
    const hero = document.createElement('div');
    hero.className = 'tournament-hero';

    const dateStr = tournament.start_date
      ? new Date(tournament.start_date).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
      : '';

    const statusBadge = tournament.status === 'live'
      ? `<span class="badge badge-live">Live</span>`
      : tournament.status === 'upcoming'
        ? `<span class="badge badge-upcoming">Upcoming</span>`
        : `<span class="badge badge-completed">Completed</span>`;

    hero.innerHTML = `
      <div class="tournament-hero-header">
        <div class="tournament-hero-icon">♟</div>
        <div class="tournament-hero-info">
          <div style="display:flex;align-items:center;gap:var(--spacing-sm);flex-wrap:wrap;margin-bottom:var(--spacing-xs)">
            <h1 class="tournament-hero-name">${tournament.name}</h1>
            ${statusBadge}
          </div>
          <div class="tournament-hero-meta">
            ${dateStr ? `<span class="tournament-hero-meta-item">📅 ${dateStr}</span>` : ''}
            ${tournament.location ? `<span class="tournament-hero-meta-item">📍 ${tournament.location}</span>` : ''}
            ${tournament.type ? `<span class="tournament-hero-meta-item">⚙️ ${tournament.type}</span>` : ''}
            ${tournament.category ? `<span class="tournament-hero-meta-item">🏷 ${tournament.category}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="tournament-stats-row">
        <div class="tournament-stat">
          <div class="tournament-stat-value">${players.length}</div>
          <div class="tournament-stat-label">Players</div>
        </div>
        <div class="tournament-stat">
          <div class="tournament-stat-value">${tournament.total_rounds ?? '—'}</div>
          <div class="tournament-stat-label">Rounds</div>
        </div>
        <div class="tournament-stat">
          <div class="tournament-stat-value" id="completed-rounds-count">${tournament.current_round ?? 0}</div>
          <div class="tournament-stat-label">Completed</div>
        </div>
        ${tournament.year ? `<div class="tournament-stat">
          <div class="tournament-stat-value">${tournament.year}</div>
          <div class="tournament-stat-label">Year</div>
        </div>` : ''}
      </div>
    `;

    // CTA row: Draft button + Refresh button (live/completed tournaments only)
    if (players.length > 0) {
      const ctaRow = document.createElement('div');
      ctaRow.style.cssText = 'padding:var(--spacing-md) var(--spacing-lg);border-top:1px solid var(--color-border);display:flex;align-items:center;gap:var(--spacing-sm);flex-wrap:wrap';

      const draftBtn = document.createElement('a');
      draftBtn.className = 'btn btn-primary';
      draftBtn.style.cssText = 'display:inline-flex;align-items:center;gap:var(--spacing-xs)';
      draftBtn.innerHTML = `♟ Draft for this tournament`;
      draftBtn.href = '#/draft';
      draftBtn.addEventListener('click', () => {
        sessionStorage.setItem('draft_prefill_tournament', tournament.id);
      });
      ctaRow.appendChild(draftBtn);

      if (tournament.lichess_broadcast_id && tournament.status !== 'upcoming') {
        const refreshBtn = document.createElement('button');
        refreshBtn.className = 'btn btn-secondary';
        refreshBtn.style.cssText = 'display:inline-flex;align-items:center;gap:var(--spacing-xs)';
        refreshBtn.innerHTML = '↻ Refresh scores';
        refreshBtn.addEventListener('click', async () => {
          refreshBtn.disabled = true;
          refreshBtn.textContent = 'Syncing…';
          try {
            const rounds = await dataStore.getRounds(tournament.id);
            const count = await syncAllRounds(tournament.id, rounds);
            showToast(`Synced — ${count} game${count !== 1 ? 's' : ''} updated`, 'success', 3000);
            // Re-render panels with fresh data
            if (this._gamesPanel) {
              this._gamesPanel.innerHTML = '';
              this._buildGamesPanel(this._gamesPanel, rounds);
            }
            if (this._standingsPanel) {
              this._standingsPanel.innerHTML = '';
              this._buildStandingsPanel(this._standingsPanel, tournament);
            }
          } catch (err) {
            showToast(`Refresh failed: ${err.message}`, 'error', 4000);
          } finally {
            refreshBtn.disabled = false;
            refreshBtn.innerHTML = '↻ Refresh scores';
          }
        });
        ctaRow.appendChild(refreshBtn);
      }

      hero.appendChild(ctaRow);
    }

    return hero;
  }

  _buildTabs(container, tournament, rounds, players) {
    const tabs = document.createElement('div');
    tabs.className = 'tabs';

    const tabDefs = [
      { id: 'standings', label: 'Standings' },
      { id: 'progress',  label: 'Progress' },
      { id: 'games',     label: 'Games' },
      { id: 'schedule',  label: 'Schedule' },
    ];

    const tabBtns = [];
    const panels = new Map();

    tabDefs.forEach(({ id, label }) => {
      const btn = document.createElement('button');
      btn.className = `tab-btn${id === 'standings' ? ' active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        tabBtns.forEach(b => b.classList.toggle('active', b === btn));
        panels.forEach((panel, panelId) => {
          panel.style.display = panelId === id ? '' : 'none';
        });
        // Lazy-load progress/schedule on first open
        if (id === 'progress' && !panel._loaded) {
          panel._loaded = true;
          this._buildProgressPanel(panel, tournament, rounds, players);
        }
        if (id === 'schedule' && !panel._loaded) {
          panel._loaded = true;
          this._buildSchedulePanel(panel, tournament, rounds);
        }
      });
      tabBtns.push(btn);
      tabs.appendChild(btn);

      const panel = document.createElement('div');
      panel.style.display = id === 'standings' ? '' : 'none';
      panels.set(id, panel);
    });

    // Pull panel reference before forEach iterates
    const progressPanel = panels.get('progress');
    const schedulePanel = panels.get('schedule');

    container.appendChild(tabs);
    panels.forEach(panel => container.appendChild(panel));

    // Save panels for LiveSync / Refresh button
    this._gamesPanel      = panels.get('games');
    this._standingsPanel  = panels.get('standings');
    this._progressPanel   = panels.get('progress');
    this._rounds = rounds;

    // Build panel contents (standings + games eagerly; progress/schedule lazily)
    this._buildStandingsPanel(this._standingsPanel, tournament);
    this._buildGamesPanel(this._gamesPanel, rounds);
  }

  // ── Points-by-round progress table ──────────────────────────────────────

  _buildProgressPanel(panel, tournament, rounds, players) {
    if (rounds.length === 0 || players.length === 0) {
      panel.appendChild(this.createEmptyState(
        `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>`,
        'No progress data',
        'Progress will appear once rounds are played.'
      ));
      return;
    }

    const spinner = this.createLoadingSpinner();
    panel.appendChild(spinner);

    // Fetch games for ALL rounds — round status in DB may be stale (RLS blocks updates),
    // so we infer whether a round has been played from its game results instead.
    Promise.all(rounds.map(r => dataStore.getGames(r.id))).then(gamesByRound => {
      spinner.remove();

      // Build per-player per-round W-L delta, then cumulative
      // playerDiffs[playerId][roundIndex] = cumulative diff after that round
      const playerDiffs = new Map(); // playerId → cumulative[0..rounds.length-1]
      for (const p of players) playerDiffs.set(p.id, []);

      let runningDiff = new Map(players.map(p => [p.id, 0]));

      rounds.forEach((round, idx) => {
        const games = gamesByRound[idx];
        const hasResults = games && games.some(g => g.result && g.result !== '*');

        if (!hasResults) {
          // No completed games in this round — append null
          for (const p of players) playerDiffs.get(p.id).push(null);
          return;
        }

        for (const p of players) {
          let delta = 0;
          for (const g of games) {
            const isWhite = g.white_player_id === p.id;
            const isBlack = g.black_player_id === p.id;
            if (!isWhite && !isBlack) continue;
            if (g.result === '*') continue;
            const won  = (g.result === '1-0' && isWhite) || (g.result === '0-1' && isBlack);
            const lost = (g.result === '0-1' && isWhite) || (g.result === '1-0' && isBlack);
            if (won) delta++;
            else if (lost) delta--;
          }
          const prev = runningDiff.get(p.id) ?? 0;
          runningDiff.set(p.id, prev + delta);
          playerDiffs.get(p.id).push(prev + delta);
        }
      });

      // Sort players by final cumulative diff (desc)
      const sortedPlayers = [...players].sort((a, b) => {
        const aLast = playerDiffs.get(a.id).filter(v => v !== null).at(-1) ?? 0;
        const bLast = playerDiffs.get(b.id).filter(v => v !== null).at(-1) ?? 0;
        return bLast - aLast;
      });

      // Build table
      const wrap = document.createElement('div');
      wrap.style.cssText = 'overflow-x:auto;padding:var(--spacing-md)';

      const table = document.createElement('table');
      table.className = 'data-table progress-table';
      table.style.cssText = 'min-width:100%;border-collapse:collapse;font-size:var(--font-size-sm)';

      // Header: Rank | Player | R1 | R2 | ... | Rn
      const thead = document.createElement('thead');
      const headerRow = document.createElement('tr');
      [['#', '3rem'], ['Player', '10rem'], ...rounds.map((_, i) => [`R${i + 1}`, '3.2rem'])].forEach(([text, w]) => {
        const th = document.createElement('th');
        th.textContent = text;
        th.style.cssText = `text-align:center;min-width:${w};padding:var(--spacing-xs) var(--spacing-sm)`;
        if (text === 'Player') th.style.textAlign = 'left';
        headerRow.appendChild(th);
      });
      thead.appendChild(headerRow);
      table.appendChild(thead);

      // Per-round max values for leader highlighting
      const roundMaxes = rounds.map((_, ri) => {
        const vals = sortedPlayers.map(p => playerDiffs.get(p.id)[ri]).filter(v => v !== null);
        return vals.length ? Math.max(...vals) : null;
      });

      const tbody = document.createElement('tbody');
      sortedPlayers.forEach((player, rank) => {
        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer';
        tr.addEventListener('click', () => { window.location.hash = `#/player/${player.id}`; });

        // Rank
        const rankTd = document.createElement('td');
        rankTd.style.cssText = 'text-align:center;font-weight:700';
        rankTd.textContent = rank + 1;
        tr.appendChild(rankTd);

        // Player name
        const nameTd = document.createElement('td');
        nameTd.style.cssText = 'font-weight:600;white-space:nowrap;padding:var(--spacing-xs) var(--spacing-sm)';
        const flag = player.country ? this._flagEmoji(player.country) : '';
        nameTd.innerHTML = `${flag ? `<span style="margin-right:4px">${flag}</span>` : ''}${player.name}`;
        tr.appendChild(nameTd);

        // Round cells
        const diffs = playerDiffs.get(player.id);
        rounds.forEach((round, ri) => {
          const val = diffs[ri];
          const td = document.createElement('td');
          td.style.cssText = 'text-align:center;padding:var(--spacing-xs) 2px;border-radius:4px';

          if (val === null) {
            td.style.color = 'var(--color-text-muted)';
            td.textContent = '';
          } else if (val > 0) {
            const isLeader = val === roundMaxes[ri];
            td.style.cssText += isLeader
              ? ';background:rgba(35,134,54,0.25);color:var(--color-win);font-weight:700'
              : ';color:var(--color-win)';
            td.textContent = `+${val}`;
          } else if (val === 0) {
            td.style.color = 'var(--color-text-muted)';
            td.textContent = '=';
          } else {
            td.style.color = 'var(--color-danger)';
            td.textContent = `${val}`;
          }
          tr.appendChild(td);
        });

        tbody.appendChild(tr);
      });

      table.appendChild(tbody);
      wrap.appendChild(table);
      panel.appendChild(wrap);

      const note = document.createElement('p');
      note.style.cssText = 'font-size:var(--font-size-xs);color:var(--color-text-muted);padding:0 var(--spacing-md) var(--spacing-md)';
      note.textContent = 'Values show cumulative wins minus losses after each round. Draws do not change the score.';
      panel.appendChild(note);

    }).catch(err => {
      spinner.remove();
      panel.appendChild(this.createErrorMessage(`Could not build progress table: ${err.message}`));
    });
  }

  // ── Round schedule ────────────────────────────────────────────────────────

  _buildSchedulePanel(panel, tournament, rounds) {
    const spinner = this.createLoadingSpinner();
    panel.appendChild(spinner);

    // Fetch games for all rounds to derive accurate status
    const gamesPromise = Promise.all(rounds.map(r => dataStore.getGames(r.id)));

    const buildFromRounds = (lichessRounds, allGamesByRound) => {
      spinner.remove();

      if (rounds.length === 0) {
        panel.appendChild(this.createEmptyState(
          `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
          'No schedule yet',
          'Round dates will appear when the schedule is published.'
        ));
        return;
      }

      const list = document.createElement('div');
      list.style.cssText = 'padding:var(--spacing-md);display:flex;flex-direction:column;gap:var(--spacing-sm)';

      // Group rounds by date
      let lastDate = null;

      rounds.forEach((round, idx) => {
        const lichessRound = lichessRounds?.[idx];
        const startsAt = lichessRound?.startsAt ? new Date(lichessRound.startsAt) : null;
        const dateStr = startsAt
          ? startsAt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
          : null;

        // Date header when it changes
        if (dateStr && dateStr !== lastDate) {
          lastDate = dateStr;
          const dh = document.createElement('div');
          dh.style.cssText = 'font-size:var(--font-size-xs);font-weight:700;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.06em;padding-top:var(--spacing-sm)';
          dh.textContent = dateStr;
          list.appendChild(dh);
        }

        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:var(--spacing-md);padding:var(--spacing-sm) var(--spacing-md);background:var(--color-surface-2);border:1px solid var(--color-border);border-radius:var(--radius-md)';

        // Round number + time
        const left = document.createElement('div');
        left.style.cssText = 'flex:1;min-width:0';
        const timeStr = startsAt
          ? startsAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
          : '';
        left.innerHTML = `
          <div style="font-weight:600;font-size:var(--font-size-sm)">Round ${round.round_number}</div>
          ${timeStr ? `<div style="font-size:var(--font-size-xs);color:var(--color-text-muted)">${timeStr}</div>` : ''}
        `;
        row.appendChild(left);

        // Status badge — derive from game data since DB round status may be stale
        const roundGames = allGamesByRound[idx];
        const allFinished = roundGames && roundGames.length > 0 && roundGames.every(g => g.result && g.result !== '*');
        const anyLive = roundGames && roundGames.some(g => g.result === '*') && roundGames.some(g => g.result && g.result !== '*');
        const hasAnyGame = roundGames && roundGames.length > 0 && roundGames.some(g => g.result);
        let badge;
        if (allFinished) {
          badge = `<span style="font-size:var(--font-size-xs);color:var(--color-win)">&#10003; Completed</span>`;
        } else if (anyLive || (hasAnyGame && roundGames.some(g => g.result === '*'))) {
          badge = `<span class="badge badge-live" style="font-size:0.65rem">Live</span>`;
        } else {
          badge = `<span style="font-size:var(--font-size-xs);color:var(--color-text-muted)">Upcoming</span>`;
        }
        const right = document.createElement('div');
        right.innerHTML = badge;
        row.appendChild(right);

        list.appendChild(row);
      });

      panel.appendChild(list);
    };

    // Try to enrich with Lichess startsAt timestamps
    if (tournament.lichess_broadcast_id) {
      Promise.all([
        getBroadcastTournament(tournament.lichess_broadcast_id).catch(() => null),
        gamesPromise
      ]).then(([broadcast, allGamesByRound]) =>
        buildFromRounds(broadcast?.rounds ?? [], allGamesByRound)
      );
    } else {
      gamesPromise.then(allGamesByRound => buildFromRounds(null, allGamesByRound));
    }
  }

  _buildStandingsPanel(panel, tournament) {
    const gen = ++this._standingsGen;
    const spinner = this.createLoadingSpinner();
    panel.appendChild(spinner);

    dataStore.getStandings(tournament.id).then(standings => {
      if (gen !== this._standingsGen) return; // stale call — skip
      spinner.remove();
      if (standings.length === 0) {
        panel.appendChild(this.createEmptyState(
          `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>`,
          'Board is not yet ranked',
          'Standings will appear once rounds begin.'
        ));
        return;
      }

      const wrap = document.createElement('div');
      wrap.className = 'standings-table';

      const table = document.createElement('table');
      table.className = 'data-table';
      table.innerHTML = `
        <thead>
          <tr>
            <th>#</th>
            <th>Player</th>
            <th>Score</th>
            <th>W</th>
            <th>D</th>
            <th>L</th>
          </tr>
        </thead>
      `;

      const tbody = document.createElement('tbody');
      for (const s of standings) {
        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer';
        tr.addEventListener('click', () => { window.location.hash = `#/player/${s.player.id}`; });

        const rankClass = ['rank-1', 'rank-2', 'rank-3'][s.rank - 1] || '';
        const titleBadge = s.player.title
          ? `<span class="title-badge title-${s.player.title.toLowerCase()}">${s.player.title}</span>`
          : '';

        tr.innerHTML = `
          <td><span class="standings-rank ${rankClass}">${s.rank}</span></td>
          <td>
            <div class="standings-player">
              <span style="font-size:1rem">${s.player.country ? this._flagEmoji(s.player.country) : ''}</span>
              ${titleBadge}
              <span style="font-weight:600;font-size:var(--font-size-sm)">${s.player.name}</span>
            </div>
          </td>
          <td><span class="standings-score">${s.score}</span></td>
          <td style="color:var(--color-win)">${s.wins}</td>
          <td style="color:var(--color-draw)">${s.draws}</td>
          <td style="color:var(--color-loss)">${s.losses}</td>
        `;
        tbody.appendChild(tr);
      }

      table.appendChild(tbody);
      wrap.appendChild(table);
      panel.appendChild(wrap);
    }).catch(err => {
      if (gen !== this._standingsGen) return;
      spinner.remove();
      panel.appendChild(this.createErrorMessage(`Could not load standings: ${err.message}`));
    });
  }

  _buildGamesPanel(panel, rounds) {
    if (rounds.length === 0) {
      panel.appendChild(this.createEmptyState(
        `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2" width="20" height="20" rx="2"/><rect x="8" y="8" width="4" height="4" fill="currentColor" opacity="0.3"/><rect x="14" y="14" width="4" height="4" fill="currentColor" opacity="0.3"/></svg>`,
        'No rounds yet',
        'Round data will appear as the tournament progresses.'
      ));
      return;
    }

    // Round selector (pill buttons)
    const roundsNav = document.createElement('div');
    roundsNav.className = 'rounds-nav';

    const gamesContainer = document.createElement('div');
    gamesContainer.className = 'games-list';
    gamesContainer.style.marginTop = 'var(--spacing-md)';

    rounds.forEach((round, idx) => {
      const btn = document.createElement('button');
      btn.className = `round-btn${idx === 0 ? ' active' : ''}`;
      btn.textContent = `Round ${round.round_number}`;
      if (round.status === 'live') {
        btn.innerHTML += ` <span class="live-dot" style="vertical-align:middle"></span>`;
      }
      btn.addEventListener('click', () => {
        roundsNav.querySelectorAll('.round-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._loadGamesForRound(round, gamesContainer);
      });
      roundsNav.appendChild(btn);
    });

    panel.appendChild(roundsNav);
    panel.appendChild(gamesContainer);

    // Load first round automatically
    this._loadGamesForRound(rounds[0], gamesContainer);
  }

  _loadGamesForRound(round, container) {
    container.innerHTML = '';
    const spinner = this.createLoadingSpinner();
    container.appendChild(spinner);

    dataStore.getGames(round.id).then(games => {
      spinner.remove();
      if (games.length === 0) {
        container.appendChild(this.createEmptyState(
          `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2" width="20" height="20" rx="2"/><rect x="8" y="8" width="4" height="4" fill="currentColor" opacity="0.3"/></svg>`,
          'Position not yet played',
          'Games will appear once the round is underway.'
        ));
        return;
      }

      for (const game of games) {
        container.appendChild(this._buildGameRow(game));
      }
    }).catch(err => {
      spinner.remove();
      container.appendChild(this.createErrorMessage(`Could not load games: ${err.message}`));
    });
  }

  _buildGameRow(game) {
    const row = document.createElement('div');
    row.className = 'game-row';
    row.addEventListener('click', () => { window.location.hash = `#/game/${game.id}`; });

    const white = game.white_player;
    const black = game.black_player;

    const resultLeft  = game.result === '1-0' ? '1'   : game.result === '1/2-1/2' ? '½' : game.result === '0-1' ? '0' : '';
    const resultRight = game.result === '0-1' ? '1'   : game.result === '1/2-1/2' ? '½' : game.result === '1-0' ? '0' : '';
    const scoreText   = game.result === '*' ? 'vs'    : game.result === '1/2-1/2' ? '½–½' : `${resultLeft} – ${resultRight}`;
    const isLive      = game.result === '*';

    row.innerHTML = `
      <div class="game-player">
        <span style="font-size:0.9rem;flex-shrink:0">${white?.country ? this._flagEmoji(white.country) : '⬜'}</span>
        <div>
          <div class="game-player-name">${white?.name ?? 'Unknown'}</div>
          <div class="game-player-rating">${white?.fide_classical ?? ''}</div>
        </div>
      </div>
      <div class="game-result-center">
        ${isLive
          ? `<span class="badge badge-live" style="font-size:0.65rem">Live</span>`
          : `<span class="game-score">${scoreText}</span>`
        }
      </div>
      <div class="game-player black">
        <span style="font-size:0.9rem;flex-shrink:0">${black?.country ? this._flagEmoji(black.country) : '⬛'}</span>
        <div>
          <div class="game-player-name">${black?.name ?? 'Unknown'}</div>
          <div class="game-player-rating">${black?.fide_classical ?? ''}</div>
        </div>
      </div>
    `;

    return row;
  }

  _startLiveSync(tournament, rounds) {
    // Poll all non-upcoming rounds every 30 s using syncAllRounds so we
    // automatically pick up any newly-started round without page reload.
    const INTERVAL_MS = 30_000;

    const doSync = async () => {
      try {
        // Re-fetch rounds from DB so newly-started rounds (status flipped to
        // 'live' by setup_candidates*.py or sync_broadcast.py) are picked up.
        const freshRounds = await dataStore.getRounds(tournament.id);
        this._rounds = freshRounds;

        const count = await syncAllRounds(tournament.id, freshRounds);

        if (count > 0) {
          showToast(`Live — ${count} game${count !== 1 ? 's' : ''} updated`, 'info', 2500);
          if (this._gamesPanel) {
            this._gamesPanel.innerHTML = '';
            this._buildGamesPanel(this._gamesPanel, freshRounds);
          }
          if (this._standingsPanel) {
            this._standingsPanel.innerHTML = '';
            this._buildStandingsPanel(this._standingsPanel, tournament);
          }
          // Progress panel will reload its own data next time the tab is opened
          if (this._progressPanel?._loaded) {
            this._progressPanel._loaded = false;
            this._progressPanel.innerHTML = '';
          }
        }
      } catch (err) {
        console.warn('[LiveSync] Auto-refresh error:', err.message);
      }
    };

    // Kick off immediately then on interval
    doSync();
    this._liveSyncTimer = setInterval(doSync, INTERVAL_MS);
  }

  destroy() {
    if (this._liveSyncTimer) {
      clearInterval(this._liveSyncTimer);
      this._liveSyncTimer = null;
    }
    super.destroy();
  }

  /** Convert ISO country code to flag emoji */
  _flagEmoji(countryCode) {
    if (!countryCode || countryCode.length !== 2) return '';
    const offset = 0x1F1E6 - 65;
    return String.fromCodePoint(
      countryCode.toUpperCase().charCodeAt(0) + offset,
      countryCode.toUpperCase().charCodeAt(1) + offset
    );
  }
}
