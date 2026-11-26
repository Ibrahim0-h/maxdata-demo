import { qsa } from './dom';

/**
 * Accessible tab behaviour for the intake "File Queue / Thumbnails /
 * Classification" panel set. Markup contract:
 *
 *   <button class="in-tab" role="tab" aria-controls="tp-queue" aria-selected="true">
 *   <div class="in-panel" role="tabpanel" id="tp-queue">
 *
 * @returns {{select: (tab: HTMLElement) => void}}
 */
export function initTabs(root = document) {
  const tabs = qsa('.in-tab', root);

  function select(tab) {
    tabs.forEach((item) => {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;

      const panel = document.getElementById(item.getAttribute('aria-controls'));
      if (panel) panel.hidden = !selected;
    });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(tab));

    tab.addEventListener('keydown', (event) => {
      const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!direction) return;

      event.preventDefault();
      const next = tabs[(index + direction + tabs.length) % tabs.length];
      select(next);
      next.focus();
    });
  });

  return { select };
}
