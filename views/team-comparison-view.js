// views/team-comparison-view.js
// Head-to-head fantasy team scorecard

import { BaseView } from './base-view.js';
import { dataStore } from '../lib/data-store.js';
import { draftStore } from '../lib/draft-store.js';
import { DRAFT_STATUS } from '../lib/draft-config.js';

export class TeamComparisonView extends BaseView {
  async render(container, _params) {
    super.render(container, _params);

    container.appendChild(this.createPageHeader('My Teams', 'Fantasy scorecard for the current draft.'));

    const spinner = this.createLoadingSpinner();
    container.appendChild(spinner);

    // Load draft and data
    try {
      await draftStore.loadLastDraft();

      if (!draftStore.draft || draftStore.status === DRAFT_STATUS.SETUP) {
        spinner.remove();
        container.appendChild(this.createEmptyState(
          `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/></svg>`,
          'No draft found',
          'You need to complete a draft before viewing your teams.',
          { label: 'Start Draft', href: '#/draft' }
        ));
        return;
      }

      const rosters = draftStore.rosters;

      // Load tournament players (scoped to the draft's tournament)
      let allPlayers;
      if (draftStore.draft.tournament_id) {
        allPlayers = await dataStore.getTournamentPlayers(draftStore.draft.tournament_id);
      } else {
        allPlayers = await dataStore.getPlayers();
      }
      const playerMap = new Map(allPlayers.map(p => [p.id, p]));

      // Load tournament info and compute fantasy scores
      let tournamentScores = null;
      let tournament = null;
      if (draftStore.draft.tournament_id) {
        try {
          tournament = await dataStore.getTournament(draftStore.draft.tournament_id);
          if (tournament.status !== 'upcoming') {
            const standings = await dataStore.getStandings(draftStore.draft.tournament_id);
            // Use real chess points: 1 per win, 0.5 per draw, 0 per loss
            tournamentScores = standings.map(s => ({
              playerId: s.player.id,
              total:    s.score,
              breakdown: { wins: s.wins, draws: s.draws, losses: s.losses },
            }));
          }
        } catch (_) { /* scores unavailable */ }
      }

      spinner.remove();

      // Status banner for upcoming tournaments
      if (tournament?.status === 'upcoming') {
        const banner = document.createElement('div');
        banner.style.cssText = 'padding:var(--spacing-md) var(--spacing-lg);background:var(--color-surface-2);border:1px solid var(--color-border);border-radius:var(--radius-md);margin-bottom:var(--spacing-lg);font-size:var(--font-size-sm);color:var(--color-text-muted);display:flex;align-items:center;gap:var(--spacing-sm)';
        banner.innerHTML = `<span style="font-size:1.1rem">⏳</span> <strong>${tournament.name}</strong> hasn't started yet — scores will appear once rounds are played.`;
        container.appendChild(banner);
      } else if (tournament?.status === 'live') {
        const banner = document.createElement('div');
        banner.style.cssText = 'padding:var(--spacing-md) var(--spacing-lg);background:var(--color-danger-subtle, rgba(248,81,73,0.1));border:1px solid var(--color-danger, #f85149);border-radius:var(--radius-md);margin-bottom:var(--spacing-lg);font-size:var(--font-size-sm);color:var(--color-danger, #f85149);display:flex;align-items:center;gap:var(--spacing-sm)';
        banner.innerHTML = `<span class="live-dot"></span> <strong>${tournament.name}</strong> is in progress — scores update as rounds are completed.`;
        container.appendChild(banner);
      }

      // Builds H2H scoreboard
      const p1Score = this._calcTeamScore(rosters.player1 ?? [], tournamentScores);
      const p2Score = this._calcTeamScore(rosters.player2 ?? [], tournamentScores);
      container.appendChild(this._buildScoreboard(p1Score, p2Score));

      // Roster comparison
      const comp = document.createElement('div');
      comp.className = 'roster-comparison';
      comp.appendChild(this._buildRosterColumn(draftStore.draft.player1_name, rosters.player1 ?? [], playerMap, tournamentScores));
      comp.appendChild(this._buildRosterColumn(draftStore.draft.player2_name, rosters.player2 ?? [], playerMap, tournamentScores));
      container.appendChild(comp);

      // Scoring legend
      container.appendChild(this._buildScoringLegend());

      // Charts (only when there are games)
      if (tournament && tournament.status !== 'upcoming') {
        try {
          const rounds   = await dataStore.getRounds(tournament.id);
          const doneRounds = rounds.filter(r => r.status !== 'upcoming');
          if (doneRounds.length > 0) {
            const gamesByRound = await Promise.all(doneRounds.map(r => dataStore.getGames(r.id)));
            const roundGames   = Object.fromEntries(doneRounds.map((r, i) => [r.id, gamesByRound[i]]));
            container.appendChild(this._buildCharts(
              doneRounds, roundGames,
              rosters.player1 ?? [], rosters.player2 ?? [],
              playerMap, tournament
            ));
          }
        } catch (_) { /* charts are optional */ }
      }

    } catch (err) {
      spinner.remove();
      container.appendChild(this.createErrorMessage(`Failed to load teams: ${err.message}`));
    }
  }

  _calcTeamScore(rosterIds, tournamentScores) {
    if (!tournamentScores) return 0;
    return rosterIds.reduce((sum, id) => {
      const entry = tournamentScores.find(s => s.playerId === id);
      return sum + (entry?.total ?? 0);
    }, 0);
  }

  _buildScoreboard(p1Score, p2Score) {
    const sb = document.createElement('div');
    sb.className = 'h2h-scoreboard';
    sb.innerHTML = `
      <div class="h2h-team">
        <h2 class="h2h-team-name">${draftStore.draft.player1_name}</h2>
        <div class="h2h-team-score">${p1Score}</div>
        <div class="h2h-team-sub">pts</div>
      </div>
      <div class="h2h-vs">vs</div>
      <div class="h2h-team">
        <h2 class="h2h-team-name">${draftStore.draft.player2_name}</h2>
        <div class="h2h-team-score">${p2Score}</div>
        <div class="h2h-team-sub">pts</div>
      </div>
    `;
    return sb;
  }

  _buildRosterColumn(playerName, rosterIds, playerMap, tournamentScores) {
    const col = document.createElement('div');
    col.className = 'roster-column';

    const header = document.createElement('div');
    header.className = 'roster-column-header';
    header.textContent = playerName;
    col.appendChild(header);

    if (rosterIds.length === 0) {
      const empty = document.createElement('p');
      empty.style.cssText = 'font-size:var(--font-size-sm);color:var(--color-text-muted);text-align:center;padding:var(--spacing-md)';
      empty.textContent = 'The board is empty. Start the draft to build your lineup.';
      col.appendChild(empty);
      return col;
    }

    for (const playerId of rosterIds) {
      const player = playerMap.get(playerId);
      const scoreEntry = tournamentScores?.find(s => s.playerId === playerId);

      const card = document.createElement('div');
      card.className = 'roster-player-scorecard';

      const titleHTML = player?.title
        ? `<span class="title-badge title-${player.title.toLowerCase()}" style="font-size:0.6rem">${player.title}</span>`
        : '';

      card.innerHTML = `
        <div class="scorecard-player-header">
          <img class="avatar avatar-sm" src="${player?.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(player?.name || '?')}&size=64&background=B5894A&color=0D1117`}" alt="">
          ${titleHTML}
          <span class="scorecard-player-name">${player?.name ?? playerId}</span>
          <div>
            <div class="scorecard-fantasy-pts">${scoreEntry?.total ?? 0}</div>
            <div class="scorecard-pts-label">pts</div>
          </div>
        </div>
        ${scoreEntry ? `
          <div class="scorecard-rounds">
            ${this._buildRoundPips(player?.id, scoreEntry)}
          </div>
        ` : '<div style="font-size:var(--font-size-xs);color:var(--color-text-muted)">No games played yet — still opening</div>'}
      `;

      card.addEventListener('click', () => { window.location.hash = `#/player/${playerId}`; });
      col.appendChild(card);
    }

    return col;
  }

  _buildRoundPips(playerId, scoreEntry) {
    if (!scoreEntry) return '';
    const { breakdown } = scoreEntry;
    const pips = [];
    for (let i = 0; i < (breakdown.wins   ?? 0); i++)
      pips.push(`<div class="scorecard-round-pip win"  title="Win">W</div>`);
    for (let i = 0; i < (breakdown.draws  ?? 0); i++)
      pips.push(`<div class="scorecard-round-pip draw" title="Draw">½</div>`);
    for (let i = 0; i < (breakdown.losses ?? 0); i++)
      pips.push(`<div class="scorecard-round-pip loss" title="Loss">L</div>`);
    return pips.join('');
  }

  // ── Charts ────────────────────────────────────────────────────────────────

  /**
   * Build a section containing two Chart.js charts:
   *  1. Team points trend  — cumulative pts per fantasy team across rounds
   *  2. Player points      — cumulative pts per drafted chess player across rounds
   */
  _buildCharts(rounds, roundGames, roster1, roster2, playerMap, tournament) {
    const p1Name = draftStore.draft.player1_name;
    const p2Name = draftStore.draft.player2_name;
    const labels = rounds.map(r => `R${r.round_number}`);

    // ── Compute per-player cumulative points across rounds ─────────────────
    const allDraftedIds = [...new Set([...roster1, ...roster2])];
    // playerPts[playerId] = [cumulative after r1, after r2, ...]
    const playerPts = Object.fromEntries(allDraftedIds.map(id => [id, []]));
    const running   = Object.fromEntries(allDraftedIds.map(id => [id, 0]));

    for (const round of rounds) {
      const games = roundGames[round.id] ?? [];
      for (const id of allDraftedIds) {
        let delta = 0;
        for (const g of games) {
          if (g.white_player_id === id || g.black_player_id === id) {
            const isWhite = g.white_player_id === id;
            if      (g.result === '1-0')     delta += isWhite ? 1   : 0;
            else if (g.result === '0-1')     delta += isWhite ? 0   : 1;
            else if (g.result === '1/2-1/2') delta += 0.5;
          }
        }
        running[id] += delta;
        playerPts[id].push(running[id]);
      }
    }

    // ── Team cumulative (sum of roster player pts) ─────────────────────────
    const teamPts = (roster) =>
      labels.map((_, ri) => roster.reduce((s, id) => s + (playerPts[id]?.[ri] ?? 0), 0));

    const t1Data = teamPts(roster1);
    const t2Data = teamPts(roster2);

    // ── Colour palettes ────────────────────────────────────────────────────
    const TEAM_COLORS = { p1: '#3B82F6', p2: '#F97316' };  // blue / orange
    const PLAYER_PALETTE = [
      '#60A5FA','#34D399','#FBBF24','#F472B6',
      '#A78BFA','#FB923C','#38BDF8','#4ADE80',
    ];

    // ── Helper: create a chart section ─────────────────────────────────────
    const makeSection = (title) => {
      const sec = document.createElement('div');
      sec.style.cssText = 'margin:var(--spacing-xl) 0';
      const h = document.createElement('h3');
      h.style.cssText = 'font-size:var(--font-size-base);font-weight:700;margin-bottom:var(--spacing-md)';
      h.textContent = title;
      sec.appendChild(h);
      return sec;
    };

    const wrap = document.createElement('div');

    // ── Chart 1: Team points trend ─────────────────────────────────────────
    if (roster1.length > 0 || roster2.length > 0) {
      const sec1 = makeSection('Team Points — Across Rounds');
      const canvasWrap1 = document.createElement('div');
      canvasWrap1.style.cssText = 'position:relative;height:260px';
      const c1 = document.createElement('canvas');
      canvasWrap1.appendChild(c1);
      sec1.appendChild(canvasWrap1);
      wrap.appendChild(sec1);

      setTimeout(() => {
        new Chart(c1.getContext('2d'), {
          type: 'line',
          data: {
            labels,
            datasets: [
              {
                label: p1Name,
                data: t1Data,
                borderColor: TEAM_COLORS.p1,
                backgroundColor: TEAM_COLORS.p1 + '22',
                borderWidth: 3,
                pointRadius: 5,
                pointHoverRadius: 7,
                pointBackgroundColor: TEAM_COLORS.p1,
                pointBorderColor: '#fff',
                pointBorderWidth: 2,
                tension: 0.25,
                fill: false,
              },
              {
                label: p2Name,
                data: t2Data,
                borderColor: TEAM_COLORS.p2,
                backgroundColor: TEAM_COLORS.p2 + '22',
                borderWidth: 3,
                pointRadius: 5,
                pointHoverRadius: 7,
                pointBackgroundColor: TEAM_COLORS.p2,
                pointBorderColor: '#fff',
                pointBorderWidth: 2,
                tension: 0.25,
                fill: false,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'top', labels: { usePointStyle: true, padding: 16 } },
              tooltip: {
                mode: 'index',
                intersect: false,
                callbacks: {
                  label: ctx => {
                    const other = ctx.chart.data.datasets[1 - ctx.datasetIndex].data[ctx.dataIndex];
                    const gap   = +(Math.abs(ctx.parsed.y - other)).toFixed(1);
                    const lead  = ctx.parsed.y > other ? `+${gap} ahead` : ctx.parsed.y < other ? `${gap} behind` : 'tied';
                    return `${ctx.dataset.label}: ${ctx.parsed.y} pts (${lead})`;
                  },
                },
              },
            },
            scales: {
              x: { grid: { display: false } },
              y: { beginAtZero: true, ticks: { stepSize: 0.5 } },
            },
          },
        });
      }, 0);
    }

    // ── Chart 2: Per-player points across rounds ───────────────────────────
    const makePlayerDataset = (ids, colorOffset) =>
      ids.map((id, i) => {
        const p     = playerMap.get(id);
        const color = PLAYER_PALETTE[(i + colorOffset) % PLAYER_PALETTE.length];
        return {
          label: p?.name ?? id,
          data:  playerPts[id] ?? [],
          borderColor: color,
          backgroundColor: color + '22',
          borderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: color,
          pointBorderColor: '#fff',
          pointBorderWidth: 1,
          tension: 0.2,
          fill: false,
        };
      });

    const playerDatasets = [
      ...makePlayerDataset(roster1, 0),
      ...makePlayerDataset(roster2, 4),
    ];

    if (playerDatasets.length > 0) {
      const sec2 = makeSection('Player Points — Across Rounds');
      const canvasWrap2 = document.createElement('div');
      canvasWrap2.style.cssText = 'position:relative;height:300px';
      const c2 = document.createElement('canvas');
      canvasWrap2.appendChild(c2);
      sec2.appendChild(canvasWrap2);

      // Ownership tags below chart
      const legend2 = document.createElement('div');
      legend2.style.cssText = 'display:flex;gap:var(--spacing-lg);flex-wrap:wrap;margin-top:var(--spacing-sm);font-size:var(--font-size-xs);color:var(--color-text-muted)';
      const tag = (name, color) => `<span style="display:inline-flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:50%;background:${color};flex-shrink:0"></span>${name}</span>`;
      legend2.innerHTML =
        `<span style="font-weight:600;color:var(--color-text-primary)">${p1Name}:</span> ` +
        roster1.map((id, i) => tag(playerMap.get(id)?.name ?? id, PLAYER_PALETTE[i % PLAYER_PALETTE.length])).join(' ') +
        `&ensp;<span style="font-weight:600;color:var(--color-text-primary)">${p2Name}:</span> ` +
        roster2.map((id, i) => tag(playerMap.get(id)?.name ?? id, PLAYER_PALETTE[(i + 4) % PLAYER_PALETTE.length])).join(' ');
      sec2.appendChild(legend2);

      wrap.appendChild(sec2);

      setTimeout(() => {
        new Chart(c2.getContext('2d'), {
          type: 'line',
          data: { labels, datasets: playerDatasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: {
                mode: 'index',
                intersect: false,
                callbacks: {
                  label: ctx => `${ctx.dataset.label}: ${ctx.parsed.y} pts`,
                },
              },
            },
            scales: {
              x: { grid: { display: false } },
              y: { beginAtZero: true, ticks: { stepSize: 0.5 } },
            },
          },
        });
      }, 0);
    }

    return wrap;
  }

  _buildScoringLegend() {
    const legend = document.createElement('div');
    legend.className = 'scoring-breakdown';
    legend.style.marginTop = 'var(--spacing-xl)';
    legend.innerHTML = `
      <h3 style="font-size:var(--font-size-base);font-weight:700;margin-bottom:var(--spacing-md)">Scoring</h3>
      <div style="display:flex;gap:var(--spacing-lg);font-size:var(--font-size-sm);flex-wrap:wrap">
        <div><strong style="color:var(--color-win)">1 pt</strong> &nbsp;Win</div>
        <div><strong style="color:var(--color-draw)">½ pt</strong> Draw</div>
        <div><strong style="color:var(--color-text-muted)">0 pts</strong> Loss</div>
      </div>
    `;
    return legend;
  }
}
