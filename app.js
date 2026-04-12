// app.js — Application bootstrap for 64Squares Chess Fantasy League

import { initTheme } from './lib/theme.js';
import { ViewManager } from './views/view-manager.js';
import { HomeView } from './views/home-view.js';
import { TournamentsView } from './views/tournaments-view.js';
import { TournamentDetailView } from './views/tournament-detail-view.js';
import { PlayersListView } from './views/players-list-view.js';
import { PlayerProfileView } from './views/player-profile-view.js';
import { GameViewerView } from './views/game-viewer-view.js';
import { DraftView } from './views/draft-view.js';
import { TeamComparisonView } from './views/team-comparison-view.js';

// Apply theme immediately to prevent FOUC
initTheme();

// Apply Chart.js defaults once the library has loaded
function applyChartDefaults() {
  if (typeof Chart === 'undefined') return;
  Chart.defaults.font.family  = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  Chart.defaults.font.size    = 13;
  Chart.defaults.color        = '#8B949E';
  Chart.defaults.borderColor  = '#30363D';
  Chart.defaults.plugins.legend.labels.boxWidth = 12;
  Chart.defaults.plugins.legend.labels.padding  = 16;
  Chart.defaults.plugins.tooltip.backgroundColor = '#262C36';
  Chart.defaults.plugins.tooltip.borderColor     = '#30363D';
  Chart.defaults.plugins.tooltip.borderWidth     = 1;
  Chart.defaults.plugins.tooltip.padding         = 10;
  Chart.defaults.plugins.tooltip.titleColor      = '#E6EDF3';
  Chart.defaults.plugins.tooltip.bodyColor       = '#8B949E';
  Chart.defaults.plugins.tooltip.cornerRadius    = 8;
  Chart.defaults.plugins.tooltip.displayColors   = true;
  Chart.defaults.plugins.tooltip.boxPadding      = 4;
}
setTimeout(applyChartDefaults, 0);

async function init() {
  console.log('[64Squares] Starting Chess Fantasy League…');

  try {
    const viewManager = new ViewManager();

    // Register all routes
    viewManager.registerView('home',        new HomeView());
    viewManager.registerView('tournaments', new TournamentsView());
    viewManager.registerView('tournament',  new TournamentDetailView());
    viewManager.registerView('players',     new PlayersListView());
    viewManager.registerView('player',      new PlayerProfileView());
    viewManager.registerView('game',        new GameViewerView());
    viewManager.registerView('draft',       new DraftView());
    viewManager.registerView('teams',       new TeamComparisonView());

    // Start hash-based routing
    viewManager.init();

    console.log('[64Squares] Application ready');

  } catch (err) {
    console.error('[64Squares] Initialization failed:', err);

    const appContainer = document.getElementById('app');
    if (appContainer) {
      appContainer.innerHTML = `
        <div class="error-message" style="padding:4rem;text-align:center;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1rem">
          <p class="error-icon" style="font-size:2.5rem">⚠️</p>
          <p style="font-size:1.125rem;font-weight:700;color:var(--color-text-primary)">Failed to load 64Squares</p>
          <p style="color:var(--color-text-muted);font-size:0.875rem">${err.message}</p>
          <p style="color:var(--color-text-muted);font-size:0.75rem;margin-top:0.5rem">See the browser console for details.</p>
        </div>
      `;
    }
  }
}

init();
