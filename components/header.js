// components/header.js
// Global header with navigation, theme toggle, and mobile drawer

import { toggleTheme, getTheme } from '../lib/theme.js';

const NAV_ITEMS = [
  {
    label: 'Home',
    hash: '#/home',
    // King — headquarters of the game
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v4M10 4h4"/><path d="M5 20h14"/><path d="M6 20c0-4 1.5-8 6-10 4.5 2 6 6 6 10"/><path d="M9 20v-3a3 3 0 0 1 6 0v3"/></svg>`
  },
  {
    label: 'Tournaments',
    hash: '#/tournaments',
    // Chess clock — time pressure of elite tournaments
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/><path d="M9 3h6"/></svg>`
  },
  {
    label: 'Draft',
    hash: '#/draft',
    // Knight — most strategic pick in the draft
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20h8"/><path d="M10 20v-3"/><path d="M14 20v-3"/><path d="M6 17h12"/><path d="M7 17c0-5 2-8 5-10 1.5 1 3 2 4 4-2 0-3 1-3 3h-2c0-1-.5-2-1-2-1 0-2 2-2 5H7Z"/></svg>`
  },
  {
    label: 'Teams',
    hash: '#/teams',
    // Queen — the power piece, represents the lineup
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20h14"/><path d="M6 20L4 8l4 3 4-7 4 7 4-3-2 12"/><circle cx="12" cy="4" r="1.5" fill="currentColor" stroke="none"/></svg>`
  },
  {
    label: 'Players',
    hash: '#/players',
    // Pawn with a crown hint — GMs start as pawns
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="6" r="3"/><path d="M5 21v-1a7 7 0 0 1 14 0v1"/><path d="M9 12l1.5 1.5L15 9"/></svg>`
  },
];

export class Header {
  constructor() {
    this.element = null;
    this.mobileDrawer = null;
    this._drawerOpen = false;
  }

  render() {
    const header = document.createElement('header');
    header.className = 'app-header';
    this.element = header;

    // ── Logo ──────────────────────────────────────────────────────────────
    const logoSection = document.createElement('div');
    logoSection.className = 'header-logo';

    const wordmark = document.createElement('div');
    wordmark.className = 'header-wordmark';
    wordmark.setAttribute('role', 'link');
    wordmark.setAttribute('tabindex', '0');
    wordmark.setAttribute('aria-label', '64Squares Home');
    wordmark.innerHTML = `
      <svg class="header-icon" width="28" height="28" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="#B5894A"/>
        <text x="16" y="22" font-family="serif" font-size="18" fill="#0D1117" text-anchor="middle">♟</text>
      </svg>
      <span class="wordmark-text" style="font-family:var(--font-family-display)"><strong>64Squares</strong></span>
    `;
    wordmark.addEventListener('click', () => { window.location.hash = '#/home'; });
    wordmark.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') window.location.hash = '#/home';
    });

    logoSection.appendChild(wordmark);
    header.appendChild(logoSection);

    // ── Desktop nav ───────────────────────────────────────────────────────
    const nav = document.createElement('nav');
    nav.className = 'header-nav';
    nav.setAttribute('aria-label', 'Main navigation');

    NAV_ITEMS.forEach(item => {
      const link = document.createElement('a');
      link.href = item.hash;
      link.className = 'nav-link';
      link.dataset.hash = item.hash;
      link.innerHTML = `${item.icon}<span>${item.label}</span>`;
      nav.appendChild(link);
    });

    header.appendChild(nav);

    // ── Actions (theme toggle + hamburger) ────────────────────────────────
    const actions = document.createElement('div');
    actions.className = 'header-actions';

    // Theme toggle
    const themeBtn = document.createElement('button');
    themeBtn.className = 'theme-toggle-btn';
    const isDark = getTheme() === 'dark';
    themeBtn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    themeBtn.innerHTML = `
      <svg class="theme-icon-sun" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:${isDark ? 'none' : 'block'}"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
      <svg class="theme-icon-moon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:${isDark ? 'block' : 'none'}"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
    `;
    themeBtn.addEventListener('click', () => toggleTheme());
    actions.appendChild(themeBtn);

    // Mobile hamburger
    const hamburger = document.createElement('button');
    hamburger.className = 'header-hamburger';
    hamburger.setAttribute('aria-label', 'Open navigation menu');
    hamburger.setAttribute('aria-expanded', 'false');
    hamburger.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>`;
    hamburger.addEventListener('click', () => this._openDrawer());
    actions.appendChild(hamburger);

    header.appendChild(actions);

    // ── Mobile drawer ─────────────────────────────────────────────────────
    this.mobileDrawer = this._buildDrawer();
    document.body.appendChild(this.mobileDrawer);

    return header;
  }

  _buildDrawer() {
    const drawer = document.createElement('div');
    drawer.className = 'mobile-nav-drawer';
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-label', 'Navigation menu');

    const overlay = document.createElement('div');
    overlay.className = 'mobile-nav-overlay';
    overlay.addEventListener('click', () => this._closeDrawer());
    drawer.appendChild(overlay);

    const panel = document.createElement('div');
    panel.className = 'mobile-nav-panel';

    // Drawer header
    const dHeader = document.createElement('div');
    dHeader.className = 'mobile-nav-header';
    dHeader.innerHTML = `
      <div style="display:flex;align-items:center;gap:0.5rem;font-weight:800;font-size:1rem;color:var(--color-text-primary)">
        <svg width="22" height="22" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#B5894A"/><text x="16" y="22" font-family="serif" font-size="18" fill="#0D1117" text-anchor="middle">♟</text></svg>
        64Squares
      </div>
    `;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'mobile-nav-close';
    closeBtn.setAttribute('aria-label', 'Close menu');
    closeBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    closeBtn.addEventListener('click', () => this._closeDrawer());
    dHeader.appendChild(closeBtn);
    panel.appendChild(dHeader);

    // Links
    const links = document.createElement('nav');
    links.className = 'mobile-nav-links';
    NAV_ITEMS.forEach(item => {
      const a = document.createElement('a');
      a.href = item.hash;
      a.className = 'mobile-nav-link';
      a.dataset.hash = item.hash;
      a.innerHTML = `${item.icon}<span>${item.label}</span>`;
      a.addEventListener('click', () => this._closeDrawer());
      links.appendChild(a);
    });
    panel.appendChild(links);

    // Footer (theme toggle in drawer)
    const dFooter = document.createElement('div');
    dFooter.className = 'mobile-nav-footer';
    dFooter.innerHTML = `<span>Theme</span>`;
    const themeBtn = document.createElement('button');
    themeBtn.className = 'btn btn-secondary';
    themeBtn.style.cssText = 'font-size:var(--font-size-xs);padding:0.25rem 0.625rem;';
    themeBtn.textContent = getTheme() === 'dark' ? '☀️ Light' : '🌙 Dark';
    themeBtn.addEventListener('click', () => {
      toggleTheme();
      themeBtn.textContent = getTheme() === 'dark' ? '☀️ Light' : '🌙 Dark';
    });
    dFooter.appendChild(themeBtn);
    panel.appendChild(dFooter);

    drawer.appendChild(panel);
    return drawer;
  }

  _openDrawer() {
    this._drawerOpen = true;
    this.mobileDrawer.classList.add('is-open');
    this.updateActiveLink();
    // Close on Escape key
    this._escListener = (e) => {
      if (e.key === 'Escape') this._closeDrawer();
    };
    document.addEventListener('keydown', this._escListener);
  }

  _closeDrawer() {
    this._drawerOpen = false;
    this.mobileDrawer.classList.remove('is-open');
    if (this._escListener) {
      document.removeEventListener('keydown', this._escListener);
      this._escListener = null;
    }
  }

  /**
   * Syncs the active state on nav links based on current hash.
   */
  updateActiveLink() {
    const current = window.location.hash || '#/home';

    // Desktop nav
    if (this.element) {
      this.element.querySelectorAll('.nav-link[data-hash]').forEach(link => {
        const h = link.dataset.hash;
        const isActive =
          current === h ||
          (h !== '#/home' && current.startsWith(h.replace('#/', '#/')));
        link.classList.toggle('active', isActive);
      });
    }

    // Mobile drawer
    if (this.mobileDrawer) {
      this.mobileDrawer.querySelectorAll('.mobile-nav-link[data-hash]').forEach(link => {
        const h = link.dataset.hash;
        const isActive =
          current === h ||
          (h !== '#/home' && current.startsWith(h.replace('#/', '#/')));
        link.classList.toggle('active', isActive);
      });
    }
  }
}
