// views/view-manager.js
// Hash-based client-side router

import { Header } from '../components/header.js';

export class ViewManager {
  constructor() {
    this.currentView = null;
    this.viewContainer = document.getElementById('app');
    this.views = new Map();
    this.header = new Header();
  }

  /**
   * Register a named view.
   * @param {string} name  - Route name (e.g. 'tournaments')
   * @param {Object} view  - View instance with render() / destroy()
   */
  registerView(name, view) {
    this.views.set(name, view);
  }

  /**
   * Start the router: listen for hash changes and handle the initial route.
   */
  init() {
    window.addEventListener('hashchange', () => this.handleRouteChange());
    this.handleRouteChange();
  }

  handleRouteChange() {
    const hash = window.location.hash || '#/home';
    // Split '#/route/param1/param2' → ['', 'home'] etc.
    const [, route, ...rest] = hash.split('/');
    this.navigateTo(route || 'home', rest);
  }

  /**
   * Navigate to a view by name.
   * @param {string} viewName
   * @param {string[]} params
   */
  async navigateTo(viewName, params = []) {
    if (this.currentView) {
      this.currentView.destroy();
    }
    this.viewContainer.innerHTML = '';

    // Header
    const headerEl = this.header.render();
    this.viewContainer.appendChild(headerEl);

    // Content wrapper
    const content = document.createElement('div');
    content.className = 'view-content';
    this.viewContainer.appendChild(content);

    const view = this.views.get(viewName);
    if (!view) {
      content.appendChild(this._notFoundPage(viewName));
      this._renderFooter();
      return;
    }

    const paramsObj = this._parseParams(viewName, params);
    this.currentView = view;
    await view.render(content, paramsObj);

    this._renderFooter();
    this.header.updateActiveLink();
  }

  _parseParams(viewName, params) {
    switch (viewName) {
      case 'tournament': return { tournamentId: params[0] };
      case 'player':     return { playerId: params[0] };
      case 'game':       return { gameId: params[0] };
      default:           return {};
    }
  }

  _notFoundPage(viewName) {
    const wrap = document.createElement('div');
    wrap.className = 'error-message';
    wrap.innerHTML = `
      <p class="error-icon">♟</p>
      <p class="error-text" style="font-size:1.125rem;font-weight:700;">Page not found</p>
      <p style="margin-top:0.5rem;color:var(--color-text-muted)">No route: ${viewName}</p>
      <a href="#/home" class="btn btn-primary" style="margin-top:1.5rem;">Back to Home</a>
    `;
    return wrap;
  }

  _renderFooter() {
    const existing = this.viewContainer.querySelector('.app-footer');
    if (existing) existing.remove();

    const footer = document.createElement('footer');
    footer.className = 'app-footer';
    footer.innerHTML = `
      <div class="app-footer-left">
        <a href="#/home" class="app-footer-brand" aria-label="64Squares Home">
          <svg width="18" height="18" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="#B5894A"/>
            <text x="16" y="22" font-family="serif" font-size="18" fill="#0D1117" text-anchor="middle">♟</text>
          </svg>
          64Squares
        </a>
        <span class="app-footer-copy">&copy; ${new Date().getFullYear()} 64Squares Fantasy</span>
      </div>
      <div class="app-footer-right">
        <div class="app-footer-links">
          <a href="#/tournaments">Tournaments</a>
          <a href="#/players">Players</a>
          <a href="#/draft">Draft</a>
        </div>
        <span class="app-footer-meta">v1.0</span>
      </div>
    `;
    this.viewContainer.appendChild(footer);
  }

  /** Programmatic navigation helper */
  static navigate(hash) {
    window.location.hash = hash;
  }
}
