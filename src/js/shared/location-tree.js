import '../../styles/pages/location-tree.css';

import { escapeHtml } from './dom';
import { formatCount } from './format';
import { icon } from './icons';

export function renderLocationTree(container, locations, onSelect) {
  const nodes = new Map(locations.map((row) => [row.id, { id: row.id, row, children: [] }]));
  const roots = [];
  for (const row of locations) {
    const node = nodes.get(row.id);
    if (!row.parent) {
      roots.push(node);
      continue;
    }
    if (!nodes.has(row.parent)) {
      const root = { id: row.parent, children: [] };
      nodes.set(root.id, root);
      roots.push(root);
    }
    nodes.get(row.parent).children.push(node);
  }

  // role by shape, not by label: building = holds levels, level = holds rooms, room = leaf
  const role = ({ children }) => {
    if (children.some((child) => child.children.length)) return 'building';
    return children.length ? 'level' : 'room';
  };

  // buildings start open, so the first view is their levels
  const expanded = new Set(roots.filter((node) => role(node) === 'building').map((node) => node.id));
  let open = expanded;
  let visible = null;
  let selectedId = null;

  function renderList(items, nested = false) {
    return `<ul class="location-tree${nested ? ' location-tree--nested' : ''}">${items
      .filter((node) => !visible || visible.has(node.id))
      .map(renderNode).join('')}</ul>`;
  }

  function renderNode(node) {
    const { id, row, children } = node;
    const label = escapeHtml(row?.location || id);
    const isOpen = open.has(id);
    const expandable = children.some((child) => !visible || visible.has(child.id));
    const content = `<b>${label}</b>
      ${row?.description ? `<span>${escapeHtml(row.description)}</span>` : ''}
      ${row?.location_code ? `<code>${escapeHtml(row.location_code)}</code>` : ''}
      ${children.length ? `<small>${formatCount(children.length, 'location')}</small>` : ''}
      ${row ? (row.encoding_note ? `<small>${escapeHtml(row.encoding_note)}</small>` : '') : '<small>Parent only, no record</small>'}`;
    return `<li class="location-tree__node location-tree__node--${role(node)}">
      <div class="location-tree__row">
        ${expandable ? `
          <button type="button" class="md-btn md-btn--icon md-btn--ghost location-tree__toggle"
            data-location-toggle="${escapeHtml(id)}" aria-expanded="${isOpen}"
            aria-label="${isOpen ? 'Collapse' : 'Expand'} ${label}">${icon(isOpen ? 'chev-d' : 'chev-r')}</button>
        ` : '<span class="location-tree__toggle"></span>'}
        ${onSelect && row
          ? `<button type="button" class="location-tree__label" data-location-id="${escapeHtml(id)}"
              aria-current="${selectedId === id}">${content}</button>`
          : `<span class="location-tree__label">${content}</span>`}
      </div>
      ${expandable ? `<div${isOpen ? '' : ' hidden'}>${isOpen ? renderList(children, true) : ''}</div>` : ''}
    </li>`;
  }

  container.onclick = (event) => {
    const toggle = event.target.closest('[data-location-toggle]');
    if (toggle) {
      const { locationToggle: id } = toggle.dataset;
      const { children, row } = nodes.get(id);
      const branch = toggle.parentElement.nextElementSibling;
      const isOpen = !open.has(id);
      if (isOpen) {
        open.add(id);
        if (!branch.firstChild) branch.innerHTML = renderList(children, true);
      } else {
        open.delete(id);
      }
      branch.hidden = !isOpen;
      toggle.setAttribute('aria-expanded', String(isOpen));
      toggle.setAttribute('aria-label', `${isOpen ? 'Collapse' : 'Expand'} ${row?.location || id}`);
      toggle.innerHTML = icon(isOpen ? 'chev-d' : 'chev-r');
      return;
    }

    const button = event.target.closest('[data-location-id]');
    if (!button) return;
    container.querySelector('[data-location-id][aria-current="true"]')?.setAttribute('aria-current', 'false');
    selectedId = button.dataset.locationId;
    button.setAttribute('aria-current', 'true');
    onSelect(nodes.get(selectedId).row);
  };

  function search(query) {
    const term = query.trim().toLowerCase();
    const matches = term
      ? locations.filter((row) => Object.values(row).some((value) => String(value ?? '').toLowerCase().includes(term)))
      : locations;
    visible = term ? new Set() : null;
    open = term ? new Set() : expanded;
    if (visible) {
      for (const row of matches) {
        visible.add(row.id);
        for (let parent = row.parent; parent && !open.has(parent); parent = nodes.get(parent).row?.parent) {
          visible.add(parent);
          open.add(parent);
        }
      }
    }
    container.innerHTML = matches.length ? renderList(roots) : '<p class="md-state">No locations match the search.</p>';
    return matches;
  }

  search('');
  return search;
}
