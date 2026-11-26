/**
 * Small DOM helpers shared by both pages.
 */
export const byId = (id) => document.getElementById(id);

export const qs = (selector, root = document) => root.querySelector(selector);

export const qsa = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ESCAPES[character]);

export function setText(element, text) {
  if (element) element.textContent = text;
}

export function setWidth(element, percent) {
  if (element) element.style.width = `${Math.max(0, Math.min(100, percent))}%`;
}

export function setBusy(element, busy) {
  if (element) element.setAttribute('aria-busy', String(busy));
}

export function debounce(callback, delay = 250) {
  let timer = null;

  return (...args) => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => callback(...args), delay);
  };
}
