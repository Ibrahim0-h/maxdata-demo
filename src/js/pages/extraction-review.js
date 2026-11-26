import '../../styles/pages/extraction-review.css';

import { services } from '../../services';
import { byId, debounce, escapeHtml, qs, qsa, setBusy, setText } from '../shared/dom';
import { formatNumber, percent } from '../shared/format';
import { icon } from '../shared/icons';
import { initSignOut, requireAuth } from '../shared/auth';
import { initBundlePicker } from '../shared/bundle-picker';
import { initThemePicker } from '../shared/theme';

const state = {
  dataset: 'assets', // any dataset shaped {columns, rows}; the table renders whichever is open
  columns: [],
  rows: [],
  filter: 'all',
  search: '',
  selectedRowId: null,
  selectedIds: new Set(),
  extracted: [],
};

/* --------------------------------------------------------------------------
   Renderers
   -------------------------------------------------------------------------- */
function renderSummary(summary) {
  setText(byId('kpiDocuments'), formatNumber(summary.documentsProcessed));
  setText(byId('kpiAssets'), formatNumber(summary.assetsExtracted));
  setText(byId('kpiReady'), formatNumber(summary.readyForImport));
  setText(byId('kpiReadyPct'), percent(summary.readyForImport, summary.assetsExtracted));
  setText(byId('kpiReview'), formatNumber(summary.needsReview));
  setText(byId('kpiReviewPct'), percent(summary.needsReview, summary.assetsExtracted));
  setText(byId('kpiException'), formatNumber(summary.exceptions));
  setText(byId('kpiExceptionPct'), percent(summary.exceptions, summary.assetsExtracted));

  const counts = {
    all: summary.assetsExtracted,
    valid: summary.readyForImport,
    review: summary.needsReview,
    exception: summary.exceptions,
    duplicate: summary.duplicates,
  };

  qsa('[data-count]').forEach((element) => {
    setText(element, formatNumber(counts[element.dataset.count] || 0));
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

function renderExtracted() {
  const wrap = byId('extractedRows');

  wrap.innerHTML = state.extracted
    .map((field) => {
      const found = field.value !== null && field.value !== undefined && field.value !== '';
      const valueCell = found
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
  const page = document.page ?? null; // null for sheets, e.g. an .xlsx equipment list
  setText(byId('docFileName'), document.fileName || 'No source document');
  setText(byId('docPageLabel'), page === null ? '' : `p.${page}`);
  setText(byId('docPageCount'), page === null ? '' : `Page ${page}`);
  setText(
    byId('docPreview'),
    document.fileName
      ? `Preview not included in the demo. Source: ${document.path || document.fileName}${page === null ? '' : `, page ${page}`}.`
      : 'This record cites no source document.'
  );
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
async function loadRows() {
  const tbody = byId('assetRows');
  setBusy(tbody, true);

  const { columns, items } = await services.assets.list({ status: state.filter, search: state.search }, state.dataset);
  state.columns = columns;
  state.rows = items;
  renderHead();
  renderRows();
  setBusy(tbody, false);
}

async function loadRowDetail(id) {
  state.selectedRowId = id;

  const [fields, document] = await Promise.all([
    services.extraction.getExtractedValues(id, state.dataset),
    services.extraction.getSourceDocument(id, state.dataset),
  ]);

  if (state.selectedRowId !== id) return;

  state.extracted = fields;
  renderExtracted();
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
      state.search = byId('assetSearch').value.trim();
      state.selectedIds.clear();
      loadRows();
    }, 250)
  );

  byId('btnImport').addEventListener('click', handleImport);
  byId('btnExportReport').addEventListener('click', handleExportReport);
}

/* --------------------------------------------------------------------------
   Bootstrap
   -------------------------------------------------------------------------- */
async function init() {
  if (!requireAuth()) return;
  initThemePicker();
  initSignOut();
  initBundlePicker();
  wireEvents();

  renderSummary(await services.extraction.getReviewSummary(state.dataset));
  await loadRows();

  if (state.rows.length) await selectRow(state.rows[0].id);
}

init();
