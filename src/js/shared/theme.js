import { qs, qsa } from './dom';

/**
 * Visual theme switching.
 *
 * The palette lives in `styles/tokens.css`; this module only decides which
 * `[data-theme]` value is on <html>. Every page template ships an inline boot
 * script that applies the stored value before first paint, so the default
 * palette is never flashed.
 *
 *   import { initThemePicker } from '../shared/theme';
 *   initThemePicker();            // builds the header picker
 */

const STORAGE_KEY = 'maxdata.theme';
const DEFAULT_PREFERENCE = 'blue';

/** Themes in menu order. `bg` is also used for the mobile browser chrome. */
export const THEMES = [
  {
    id: 'blue',
    name: 'MaxData Blue',
    note: 'Marine surfaces, electric blue',
    bg: '#040b1c',
    swatch: ['#040b1c', '#38b6ff', '#7a92b8'],
  },
  {
    id: 'graphite',
    name: 'Graphite & Amber',
    note: 'Industrial control panel',
    bg: '#0b0d10',
    swatch: ['#14171c', '#f5a524', '#808b99'],
  },
  {
    id: 'carbon',
    name: 'Carbon Dark',
    note: 'IBM Carbon grey, Maximo-native',
    bg: '#0d0d0d',
    swatch: ['#161616', '#4589ff', '#8d8d8d'],
  },
  {
    id: 'teal',
    name: 'Control Room Teal',
    note: 'Operations-room green',
    bg: '#04120f',
    swatch: ['#071a16', '#34d399', '#77a396'],
  },
  {
    id: 'violet',
    name: 'Violet Ink',
    note: 'Indigo, analytics feel',
    bg: '#08061a',
    swatch: ['#0e0b26', '#a78bfa', '#8d80b8'],
  },
  {
    id: 'daylight',
    name: 'Daylight',
    note: 'Light theme for bright rooms',
    bg: '#eef2f7',
    swatch: ['#ffffff', '#0d5cb8', '#46586f'],
  },
  {
    id: 'contrast',
    name: 'High Contrast',
    note: 'Black and yellow, no glow',
    bg: '#000000',
    swatch: ['#000000', '#ffd400', '#ffffff'],
  },
];

/** Extra menu entry: follow the OS light/dark preference. */
const AUTO = {
  id: 'auto',
  name: 'Auto',
  note: 'Match system setting',
  swatch: ['#040b1c', '#eef2f7', '#38b6ff'],
};

const OPTIONS = [...THEMES, AUTO];
const lightQuery = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: light)') : null;

const findTheme = (id) => THEMES.find((theme) => theme.id === id) || null;

function readStored() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    return null;
  }
}

function store(preference) {
  try {
    localStorage.setItem(STORAGE_KEY, preference);
  } catch (error) {
    /* private mode: the choice still applies for this page view */
  }
}

/** The stored preference: a theme id or `auto`. */
export function getThemePreference() {
  const stored = readStored();
  return stored === 'auto' || findTheme(stored) ? stored : DEFAULT_PREFERENCE;
}

/** Resolve `auto` against the OS preference. */
export function resolveTheme(preference = getThemePreference()) {
  if (preference !== 'auto') return preference;
  return lightQuery && lightQuery.matches ? 'daylight' : 'blue';
}

/** Apply a preference (not persisted) and return the concrete theme id. */
export function applyTheme(preference = getThemePreference()) {
  const resolved = resolveTheme(preference);
  const theme = findTheme(resolved) || findTheme(DEFAULT_PREFERENCE);

  document.documentElement.setAttribute('data-theme', theme.id);

  const meta = qs('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.bg);

  return theme.id;
}

/** Apply and remember a preference. */
export function setThemePreference(preference) {
  const next = preference === 'auto' || findTheme(preference) ? preference : DEFAULT_PREFERENCE;
  store(next);
  return applyTheme(next);
}

function optionMarkup(option) {
  return `
    <button class="pg-picker__opt" type="button" role="menuitemradio" aria-checked="false" data-theme-option="${option.id}">
      <span class="pg-picker__sw" aria-hidden="true">${option.swatch
        .map((color) => `<i style="background:${color}"></i>`)
        .join('')}</span>
      <span class="pg-picker__txt"><b>${option.name}</b><span>${option.note}</span></span>
      <svg class="md-ic" aria-hidden="true"><use href="#i-check"/></svg>
    </button>`;
}

/**
 * Build the header picker inside `[data-theme-picker]` and keep it in sync
 * with the active preference. Safe to call once per page.
 */
export function initThemePicker(root = document) {
  const host = qs('[data-theme-picker]', root);
  if (!host) return null;

  host.classList.add('pg-picker');
  host.innerHTML = `
    <button class="md-btn md-btn--icon md-btn--ghost pg-picker__btn" type="button"
      aria-label="Colour theme" aria-haspopup="true" aria-expanded="false" aria-controls="md-theme-menu">
      <svg class="md-ic" aria-hidden="true"><use href="#i-palette"/></svg>
    </button>
    <div class="pg-picker__menu" id="md-theme-menu" role="menu" aria-label="Colour theme" hidden>
      ${OPTIONS.map(optionMarkup).join('')}
    </div>`;

  const button = qs('.pg-picker__btn', host);
  const menu = qs('.pg-picker__menu', host);
  const options = qsa('.pg-picker__opt', menu);

  const isOpen = () => !menu.hidden;

  function sync() {
    const preference = getThemePreference();
    const resolved = resolveTheme(preference);
    const resolvedName = findTheme(resolved).name;

    options.forEach((option) => {
      option.setAttribute('aria-checked', String(option.dataset.themeOption === preference));
    });

    const label =
      preference === 'auto' ? `Auto (${resolvedName})` : findTheme(preference).name;
    button.setAttribute('aria-label', `Colour theme: ${label}`);
    button.title = `Theme: ${label}`;
  }

  function open(focusOption = false) {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    sync();
    if (focusOption) {
      const selected = options.find((option) => option.getAttribute('aria-checked') === 'true');
      (selected || options[0]).focus();
    }
  }

  function close({ restoreFocus = false } = {}) {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button.focus();
  }

  function choose(option) {
    setThemePreference(option.dataset.themeOption);
    sync();
    close({ restoreFocus: true });
  }

  button.addEventListener('click', () => (isOpen() ? close() : open()));

  button.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open(true);
    }
  });

  options.forEach((option, index) => {
    option.addEventListener('click', () => choose(option));

    option.addEventListener('keydown', (event) => {
      const moves = { ArrowDown: 1, ArrowUp: -1 };
      const step = moves[event.key];

      if (step) {
        event.preventDefault();
        options[(index + step + options.length) % options.length].focus();
        return;
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        options[event.key === 'Home' ? 0 : options.length - 1].focus();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        close({ restoreFocus: true });
      }
    });
  });

  // Close on outside press and when focus leaves the picker entirely.
  document.addEventListener('pointerdown', (event) => {
    if (isOpen() && !host.contains(event.target)) close();
  });
  host.addEventListener('focusout', (event) => {
    if (isOpen() && !host.contains(event.relatedTarget)) close();
  });

  // `auto` follows the OS live; manual choices are left alone.
  if (lightQuery) {
    const onSystemChange = () => {
      if (getThemePreference() === 'auto') {
        applyTheme('auto');
        sync();
      }
    };
    if (lightQuery.addEventListener) lightQuery.addEventListener('change', onSystemChange);
    else if (lightQuery.addListener) lightQuery.addListener(onSystemChange);
  }

  // Keep other open tabs (intake + review) in step with this one.
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    applyTheme(getThemePreference());
    sync();
  });

  // Normalise the boot script's value: an unknown or stale stored id must not
  // leave the picker claiming a theme the page is not actually using.
  applyTheme(getThemePreference());
  sync();
  return { open, close, sync };
}
