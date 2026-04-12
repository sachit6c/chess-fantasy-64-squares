// lib/theme.js
// Theme management: dark / light mode with system-preference default

const STORAGE_KEY = 'chess_fl_theme';
const ROOT = document.documentElement;

function applyTheme(theme) {
  ROOT.dataset.theme = theme;
  document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
    btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    const sun  = btn.querySelector('.theme-icon-sun');
    const moon = btn.querySelector('.theme-icon-moon');
    if (sun)  sun.style.display  = theme === 'dark'  ? 'none'  : 'block';
    if (moon) moon.style.display = theme === 'dark'  ? 'block' : 'none';
  });
}

export function getTheme() {
  return ROOT.dataset.theme || 'dark';
}

export function toggleTheme() {
  const next = getTheme() === 'dark' ? 'light' : 'dark';
  localStorage.setItem(STORAGE_KEY, next);
  applyTheme(next);
}

export function initTheme() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === 'dark' || stored === 'light') {
    applyTheme(stored);
  } else {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      if (!localStorage.getItem(STORAGE_KEY)) {
        applyTheme(e.matches ? 'dark' : 'light');
      }
    });
  }
}

/**
 * Returns theme-aware color values for Chart.js configuration.
 */
export function getChartTheme() {
  const style = getComputedStyle(document.documentElement);
  const get = v => style.getPropertyValue(v).trim();
  return {
    textColor:     get('--color-text-secondary') || '#8B949E',
    titleColor:    get('--color-text-primary')   || '#E6EDF3',
    gridColor:     get('--color-border')         || '#30363D',
    tooltipBg:     get('--color-bg-elevated')    || '#2E343D',
    tooltipBorder: get('--color-border')         || '#30363D',
    pointBg:       get('--color-bg-card')        || '#242930',
  };
}
