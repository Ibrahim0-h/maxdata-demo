import '../../styles/pages/extraction-review.css';

import { services } from '../../services';
import { readStored, writeStored } from '../../services/demo-api';
import { byId, debounce, escapeHtml, qs, qsa, setBusy, setText } from '../shared/dom';
import { formatNumber } from '../shared/format';
import { icon } from '../shared/icons';
import { initSignOut, requireAuth } from '../shared/auth';
import { renderBundleHeader } from '../shared/bundle-header';
import { renderLocationTree } from '../shared/location-tree';
import { initThemePicker } from '../shared/theme';

const datasetLabels = {
  assets: 'Assets',
  jobplans: 'Job Plans',
  locations: 'Locations',
  spareparts: 'Spare Parts',
  classes: 'Classes',
};
const datasetKey = (project) => `maxdata.review.${project.id}`;

const state = {
  project: null,
  dataset: null,
  datasetVersion: 0,
  columns: [],
  rows: [],
  filter: 'all',
  search: '',
  filterLocations: null,
  selectedRowId: null,
  selectedIds: new Set(),
};

/* --------------------------------------------------------------------------
   Renderers
   -------------------------------------------------------------------------- */
function renderSummary(counts = {}) {
  qsa('[data-count]').forEach((element) => {
    const count = counts[element.dataset.count];
    setText(element, count === undefined ? '–' : formatNumber(count));
  });
}

function renderTabs(project, datasets) {
  const tablist = byId('datasetTabs');
  tablist.innerHTML = datasets.map((dataset) => `
    <button type="button" class="in-tab" role="tab" id="tab-${dataset}" data-dataset="${dataset}"
      aria-controls="datasetPanel">${datasetLabels[dataset]} <span>(${formatNumber(project.counts[dataset])})</span></button>
  `).join('');

  const tabs = qsa('[role="tab"]', tablist);
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => openDataset(tab.dataset.dataset));
    tab.addEventListener('keydown', (event) => {
      let next;
      switch (event.key) {
        case 'ArrowRight': next = (index + 1) % tabs.length; break;
        case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break;
        case 'Home': next = 0; break;
        case 'End': next = tabs.length - 1; break;
        default: return;
      }
      event.preventDefault();
      tabs[next].focus();
      openDataset(tabs[next].dataset.dataset);
    });
  });
}

// the dataset's column labels between the select-all and actions cells
function renderHead() {
  const head = qs('.md-table thead tr');
  [...head.children].slice(1, -1).forEach((cell) => cell.remove());
  head.lastElementChild.insertAdjacentHTML('beforebegin', state.columns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join(''));
}

function row(item) {
  const selected = state.selectedIds.has(item.id);
  const cells = state.columns.map((column) => {
    const text = escapeHtml(item[column.key]);
    return `<td title="${text}">${text}</td>`;
  });

  return `
    <tr data-row-id="${escapeHtml(item.id)}"${selected ? ' aria-selected="true"' : ''}>
      <td class="c-check">
        <input type="checkbox" class="md-check" aria-label="Select ${escapeHtml(item.id)}"${selected ? ' checked' : ''}>
      </td>
      ${cells.join('')}
      <td class="c-act">
        <button class="md-btn md-btn--icon md-btn--ghost" aria-label="Row actions">${icon('dots-v')}</button>
      </td>
    </tr>`;
}

function renderRows() {
  const tbody = byId('assetRows');

  if (!state.rows.length) {
    tbody.innerHTML = `<tr><td colspan="${qsa('.md-table thead th').length}" class="md-state">No records match the current filters.</td></tr>`;
  } else {
    tbody.innerHTML = state.rows.map(row).join('');
  }

  updateSelectAll();
}

// "pump_type: fuel; flow: not specified" -> one row per attribute; blanks muted
function attributeList(text) {
  const rows = String(text)
    .split(';')
    .map((pair) => pair.split(/:(.*)/s).map((part) => (part || '').trim()))
    .filter(([name]) => name)
    .map(([name, value]) => {
      const blank = !value || value === '—' || value === 'not specified';
      return `<dt>${escapeHtml(name.replace(/_/g, ' '))}</dt><dd${blank ? ' class="is-blank"' : ''}>${escapeHtml(blank ? 'not specified' : value)}</dd>`;
    });
  return `<dl class="wk-attrs">${rows.join('')}</dl>`;
}

function renderExtracted(fields = []) {
  const wrap = byId('extractedRows');
  if (!fields.length) {
    wrap.innerHTML = '<p class="md-state">Select a record to review its extracted values.</p>';
    return;
  }

  wrap.innerHTML = fields
    .map((field) => {
      const found = field.value !== null && field.value !== undefined && field.value !== '';
      const valueCell = found && field.key === 'attribute_values'
        ? attributeList(field.value)
        : found
        ? `<input class="md-cell-input wk-field__input" type="text" value="${escapeHtml(field.value)}" aria-label="${escapeHtml(field.field)}" readonly>`
        : `<span class="wk-field__missing">${icon('alert')}Not found</span>`;

      return `
        <div class="wk-field">
          <div class="wk-field__h">
            <span class="wk-field__label">${escapeHtml(field.field)}</span>
          </div>
          ${valueCell}
        </div>`;
    })
    .join('');
}

// no PDFs ship with the demo: the viewer names the file and page instead of showing them
function renderSourceDocument(document) {
  const { fileName, page = null, path } = document || {};
  byId('docType').hidden = !/\.pdf$/i.test(fileName || '');
  setText(byId('docFileName'), fileName || 'Source document');
  setText(byId('docPageLabel'), page === null ? '' : `p.${page}`);
  setText(byId('docPageCount'), page === null ? '' : `Page ${page}`);
  let preview = 'Select a record to see its source document.';
  if (document) {
    preview = fileName
      ? `Preview not included in the demo. Source: ${path || fileName}${page === null ? '' : `, page ${page}`}.`
      : 'This record cites no source document.';
  }
  setText(byId('docPreview'), preview);
}

function updateSelectAll() {
  const checkboxes = qsa('#assetRows tr[data-row-id] .md-check');
  const selectAll = byId('selectAll');
  const checked = checkboxes.filter((checkbox) => checkbox.checked).length;

  selectAll.checked = checkboxes.length > 0 && checked === checkboxes.length;
  selectAll.indeterminate = checked > 0 && checked < checkboxes.length;
}

function flashButton(button, label) {
  const original = button.innerHTML;
  button.innerHTML = `${icon('check')}${escapeHtml(label)}`;
  window.setTimeout(() => {
    button.innerHTML = original;
  }, 1800);
}

/* --------------------------------------------------------------------------
   Data loading
   -------------------------------------------------------------------------- */
async function openDataset(dataset) {
  if (state.dataset === dataset) return;
  state.dataset = dataset;
  const version = ++state.datasetVersion;
  const isLocations = dataset === 'locations';
  writeStored('localStorage', datasetKey(state.project), dataset);

  qsa('#datasetTabs [role="tab"]').forEach((tab) => {
    const selected = tab.dataset.dataset === dataset;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  const panel = byId('datasetPanel');
  panel.setAttribute('aria-labelledby', `tab-${dataset}`);
  panel.scrollTo(0, 0);
  byId('extractedRows').scrollTop = 0;

  const search = byId('assetSearch');
  const searchLabel = `Search ${datasetLabels[dataset].toLowerCase()}`;
  search.value = '';
  search.placeholder = `${searchLabel}…`;
  search.setAttribute('aria-label', searchLabel);
  state.search = '';
  state.filter = 'all';
  state.filterLocations = null;
  qsa('[data-filter]').forEach((chip) => {
    chip.hidden = isLocations;
    chip.setAttribute('aria-pressed', String(chip.dataset.filter === 'all'));
  });
  state.selectedIds.clear();
  state.selectedRowId = null;
  state.columns = [];
  state.rows = [];
  byId('recordsTable').hidden = isLocations;
  const locationRows = byId('locationRows');
  locationRows.hidden = !isLocations;
  locationRows.innerHTML = isLocations ? '<p class="md-state">Loading locations…</p>' : '';
  byId('assetRows').innerHTML = '<tr><td colspan="2" class="md-state">Loading records…</td></tr>';
  renderHead();
  updateSelectAll();
  renderExtracted();
  renderSourceDocument();
  renderSummary();

  const summary = await services.extraction.getReviewSummary(dataset);
  if (version !== state.datasetVersion) return;
  renderSummary(summary);
  if (isLocations) {
    const locations = await services.locations.list();
    if (version !== state.datasetVersion) return;
    state.rows = locations;
    state.filterLocations = renderLocationTree(locationRows, locations, (row) => {
      state.selectedIds.clear();
      state.selectedIds.add(row.id);
      loadRowDetail(row.id);
    });
    if (state.search) state.rows = state.filterLocations(state.search);
  } else {
    await loadRows(true);
  }
}

async function loadRows(selectFirst = false) {
  const { dataset, datasetVersion, filter, search } = state;
  const tbody = byId('assetRows');
  setBusy(tbody, true);

  const { columns, items } = await services.assets.list({ status: filter, search }, dataset);
  if (datasetVersion !== state.datasetVersion || filter !== state.filter || search !== state.search) return;
  // attribute values: inspector panel only, too long for a cell
  state.columns = columns.filter((column) => column.key !== 'attribute_values');
  state.rows = items;
  renderHead();
  renderRows();
  setBusy(tbody, false);
  if (selectFirst && state.rows.length) await selectRow(state.rows[0].id);
}

async function loadRowDetail(id) {
  const { dataset, datasetVersion } = state;
  state.selectedRowId = id;

  const [fields, document] = await Promise.all([
    services.extraction.getExtractedValues(id, dataset),
    services.extraction.getSourceDocument(id, dataset),
  ]);

  if (datasetVersion !== state.datasetVersion || state.selectedRowId !== id) return;

  renderExtracted(fields);
  renderSourceDocument(document);
}

function findRow(id) {
  return qsa('#assetRows tr[data-row-id]').find((item) => item.dataset.rowId === id) || null;
}

async function selectRow(id) {
  const tr = findRow(id);
  state.selectedIds.add(id);

  if (tr) {
    tr.setAttribute('aria-selected', 'true');
    const checkbox = qs('.md-check', tr);
    if (checkbox) checkbox.checked = true;
  }

  updateSelectAll();
  await loadRowDetail(id);
}

/* --------------------------------------------------------------------------
   Commit actions
   -------------------------------------------------------------------------- */
async function handleImport() {
  const selected = [...state.selectedIds];
  const ids = selected.length ? selected : state.rows.map((item) => item.id);
  if (!ids.length) return;

  const button = byId('btnImport');
  button.disabled = true;

  const result = await services.assets.importToMaximo(ids);
  flashButton(button, `Imported ${formatNumber(result.imported)}`);
  button.disabled = false;
}

async function handleExportReport() {
  const button = byId('btnExportReport');
  button.disabled = true;

  const report = await services.assets.exportReviewReport({ status: state.filter, search: state.search }, state.dataset);
  const url = URL.createObjectURL(new Blob([report.content], { type: report.mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = report.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  flashButton(button, 'Report downloaded');
  button.disabled = false;
}

/* --------------------------------------------------------------------------
   Events
   -------------------------------------------------------------------------- */
function wireEvents() {
  byId('bundleSwitch').addEventListener('click', (event) => {
    const button = event.target.closest('[data-bundle-id]');
    if (button) openBundle(services.bundles.list.find((project) => project.id === button.dataset.bundleId));
  });

  byId('assetRows').addEventListener('click', async (event) => {
    const tr = event.target.closest('tr[data-row-id]');
    if (!tr) return;
    if (event.target.closest('button') || event.target.matches('input[type="checkbox"]')) return;

    const { rowId } = tr.dataset;

    if (state.selectedIds.has(rowId)) {
      state.selectedIds.delete(rowId);
      tr.removeAttribute('aria-selected');
      const checkbox = qs('.md-check', tr);
      if (checkbox) checkbox.checked = false;
      updateSelectAll();
      return;
    }

    await selectRow(rowId);
  });

  byId('assetRows').addEventListener('change', async (event) => {
    if (!event.target.matches('input[type="checkbox"]')) return;

    const tr = event.target.closest('tr[data-row-id]');
    if (!tr) return;

    const { rowId } = tr.dataset;

    if (event.target.checked) {
      await selectRow(rowId);
    } else {
      state.selectedIds.delete(rowId);
      tr.removeAttribute('aria-selected');
      updateSelectAll();
    }
  });

  byId('selectAll').addEventListener('change', (event) => {
    const checked = event.target.checked;

    qsa('#assetRows tr[data-row-id]').forEach((tr) => {
      const checkbox = qs('.md-check', tr);
      if (checkbox) checkbox.checked = checked;

      if (checked) {
        state.selectedIds.add(tr.dataset.rowId);
        tr.setAttribute('aria-selected', 'true');
      } else {
        state.selectedIds.delete(tr.dataset.rowId);
        tr.removeAttribute('aria-selected');
      }
    });

    updateSelectAll();
  });

  qsa('.pg-toolbar .md-chip[data-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      qsa('.pg-toolbar .md-chip[data-filter]').forEach((item) => item.setAttribute('aria-pressed', 'false'));
      chip.setAttribute('aria-pressed', 'true');

      state.filter = chip.dataset.filter;
      state.selectedIds.clear();
      loadRows();
    });
  });

  byId('assetSearch').addEventListener(
    'input',
    debounce(() => {
      const search = byId('assetSearch').value.trim();
      if (search === state.search) return;
      state.search = search;
      if (state.dataset === 'locations') {
        if (state.filterLocations) state.rows = state.filterLocations(search);
      } else {
        state.selectedIds.clear();
        loadRows();
      }
    }, 250)
  );

  byId('btnImport').addEventListener('click', handleImport);
  byId('btnExportReport').addEventListener('click', handleExportReport);
}

/* --------------------------------------------------------------------------
   Bootstrap
   -------------------------------------------------------------------------- */
function openBundle(project) {
  if (project === state.project) return;
  const previous = state.dataset;
  state.project = project;
  state.dataset = null;
  services.bundles.select(project);
  renderBundleHeader(project);
  qsa('#bundleSwitch button').forEach((button) =>
    button.setAttribute('aria-pressed', String(button.dataset.bundleId === project.id))
  );

  const datasets = Object.keys(datasetLabels).filter((dataset) => project.datasets.includes(dataset));
  renderTabs(project, datasets);
  const stored = readStored('localStorage', datasetKey(project));
  return openDataset([previous, stored].find((dataset) => datasets.includes(dataset)) || datasets[0]);
}

async function init() {
  if (!requireAuth()) return;
  initThemePicker();
  initSignOut();
  byId('bundleSwitch').innerHTML = services.bundles.list.map((project) => `
    <button class="md-chip" type="button" data-bundle-id="${escapeHtml(project.id)}"
      aria-label="${escapeHtml(`${project.id} · ${project.name}`)}">${escapeHtml(project.id)}</button>
  `).join('');
  wireEvents();
  window.addEventListener('pageshow', (event) => {
    const project = event.persisted && services.bundles.stored();
    if (project) openBundle(project);
  });
  await openBundle(services.bundles.current);
}

init();
