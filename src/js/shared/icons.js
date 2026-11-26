import { escapeHtml } from './dom';

/**
 * Render an icon from the shared SVG sprite (`src/partials/icons.html`).
 *
 * @param {string} name - sprite symbol name without the `i-` prefix, e.g. "check"
 * @param {string} [className]
 */
export const icon = (name, className = 'md-ic') =>
  `<svg class="${className}" aria-hidden="true"><use href="#i-${escapeHtml(name)}"/></svg>`;
