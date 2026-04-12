// views/base-view.js
// Base view class with common helpers

export class BaseView {
  constructor() {
    this.root = null;
  }

  /**
   * Renders the view into a container.
   * @param {HTMLElement} container
   * @param {Object} params - Route parameters
   */
  async render(container, params) {
    this.root = container;
    // Override in subclass
  }

  /**
   * Cleans up view resources.
   */
  destroy() {
    if (this.root) {
      this.root.innerHTML = '';
      this.root = null;
    }
  }

  /**
   * Creates an element with classes and optional text content.
   * @param {string} tag
   * @param {string|string[]} classes
   * @param {string} text
   */
  createElement(tag, classes = [], text = '') {
    const el = document.createElement(tag);
    if (typeof classes === 'string') classes = [classes];
    const valid = classes.filter(c => c && c.trim());
    if (valid.length > 0) el.classList.add(...valid);
    if (text) el.textContent = text;
    return el;
  }

  createLoadingSpinner() {
    const wrap = this.createElement('div', 'loading-spinner');
    wrap.innerHTML = `<div class="spinner"></div><p>Calculating…</p>`;
    return wrap;
  }

  createErrorMessage(message) {
    const wrap = this.createElement('div', 'error-message');
    // Sanitize message to prevent XSS — set as textContent only
    const icon = document.createElement('p');
    icon.className = 'error-icon';
    icon.textContent = '♟';
    const text = document.createElement('p');
    text.className = 'error-text';
    text.textContent = message;
    wrap.appendChild(icon);
    wrap.appendChild(text);
    return wrap;
  }

  createEmptyState(svgIcon, title, subtitle, cta = null) {
    const el = this.createElement('div', 'empty-state');
    const iconWrap = document.createElement('div');
    iconWrap.className = 'empty-state-icon';
    iconWrap.innerHTML = svgIcon; // SVG is trusted app content

    const h = document.createElement('h3');
    h.style.fontFamily = 'var(--font-family-display)';
    h.textContent = title;

    const p = document.createElement('p');
    p.textContent = subtitle;

    el.appendChild(iconWrap);
    el.appendChild(h);
    el.appendChild(p);

    if (cta) {
      const btn = document.createElement('a');
      btn.href = cta.href;
      btn.className = 'btn btn-primary';
      btn.textContent = cta.label;
      el.appendChild(btn);
    }

    return el;
  }

  /**
   * Creates a page header section.
   * @param {string} title
   * @param {string} subtitle
   * @param {HTMLElement[]} actions
   */
  createPageHeader(title, subtitle = '', actions = []) {
    const header = this.createElement('div', 'page-header');

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;gap:1rem;flex-wrap:wrap;';

    const left = document.createElement('div');
    const h = document.createElement('h1');
    h.className = 'page-header-title';
    h.textContent = title;
    left.appendChild(h);

    if (subtitle) {
      const p = document.createElement('p');
      p.className = 'page-header-subtitle';
      p.textContent = subtitle;
      left.appendChild(p);
    }

    row.appendChild(left);

    if (actions.length > 0) {
      const actionsWrap = document.createElement('div');
      actionsWrap.style.cssText = 'display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;';
      actions.forEach(a => actionsWrap.appendChild(a));
      row.appendChild(actionsWrap);
    }

    header.appendChild(row);
    return header;
  }
}
