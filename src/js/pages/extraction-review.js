import '../../styles/pages/extraction-review.css';

import { config } from '../../config';
import { services } from '../../services';
import { byId, debounce, escapeHtml, qs, qsa, setBusy, setText } from '../shared/dom';
import { formatNumber, percent } from '../shared/format';
import { icon } from '../shared/icons';
import { initSignOut, requireAuth } from '../shared/auth';
import { initThemePicker } from '../shared/theme';

const projectId = config.defaultProjectId;

const STATUS = {
  valid: { tone: 'valid', icon: 'check-c', label: 'Valid' },
  review: { tone: 'review', icon: 'alert', label: 'Review' },
  missing: { tone: 'missing', icon: 'warn', label: 'Missing Field' },
  exception: { tone: 'exception', icon: 'alert', label: 'Exception' },
  duplicate: { tone: 'duplicate', icon: 'copy', label: 'Duplicate' },
};

const state = {
  projectId,
  assets: [],
  summary: null,
  filter: 'all',
  search: '',
  selectedAssetId: null,
  selectedIds: new Set(),
  extracted: [],
  sourceDocument: null,
  docPage: 1,
};

/* --------------------------------------------------------------------------
   Renderers
   -------------------------------------------------------------------------- */
function renderProject(project) {
  setText(byId('projName'), project.name);
  byId('projMeta').innerHTML = `${escapeHtml(project.sector)} <span>|</span> ${escapeHtml(
    project.deliveryType
  )} <span>|</span> ${escapeHtml(project.phase)}`;
  setText(byId('projId'), project.id);
  setText(byId('projStart'), project.startDate);
  setText(byId('projGoLive'), project.goLiveDate);
}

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

// real mode shows only what GET /assets returns; the mock keeps the design's columns
const BACKEND_COLUMNS = [
  ['Asset Tag', (asset) => asset.tag],
  ['Name', (asset) => asset.description],
  ['System', (asset) => asset.system],
  ['Subsystem', (asset) => asset.subsystem],
  ['Source File', (asset) => asset.sourceFile, 'c-file'],
  ['Page', (asset) => asset.page],
];

function backendCells(asset) {
  return BACKEND_COLUMNS.map(([, value, className]) => {
    const text = escapeHtml(value(asset));
    return `<td${className ? ` class="${className}"` : ''} title="${text}">${text}</td>`;
  }).join('');
}

function assetRow(asset) {
  const selected = state.selectedIds.has(asset.id);

  return `
    <tr data-asset-id="${escapeHtml(asset.id)}"${selected ? ' aria-selected="true"' : ''}>
      <td class="c-check">
        <input type="checkbox" class="md-check" aria-label="Select ${escapeHtml(asset.tag || asset.description)}"${selected ? ' checked' : ''}>
      </td>
      ${config.useMocks ? designCells(asset) : backendCells(asset)}
      <td class="c-act">
        <button class="md-btn md-btn--icon md-btn--ghost" aria-label="Row actions">${icon('dots-v')}</button>
      </td>
    </tr>`;
}

function designCells(asset) {
  const status = STATUS[asset.validationStatus] || STATUS.review;
  return `
      <td>${escapeHtml(asset.tag)}</td>
      <td>${escapeHtml(asset.description)}</td>
      <td>${escapeHtml(asset.location)}</td>
      <td>${escapeHtml(asset.assetType)}</td>
      <td>${escapeHtml(asset.manufacturer)}</td>
      <td>${escapeHtml(asset.model)}</td>
      <td>${escapeHtml(asset.serialNumber)}</td>
      <td>${escapeHtml(asset.warrantyExpiry || '–')}</td>
      <td>${escapeHtml(asset.sourceDocument)}</td>
      <td>
        <span class="md-badge md-badge--${status.tone}">${icon(status.icon)}<span>${escapeHtml(
    status.label
  )}</span></span>
      </td>`;
}

function renderRows() {
  const tbody = byId('assetRows');

  if (!state.assets.length) {
    tbody.innerHTML = `<tr><td colspan="${qsa('.md-table thead th').length}" class="md-state">No assets match the current filters.</td></tr>`;
  } else {
    tbody.innerHTML = state.assets.map(assetRow).join('');
  }

  updateSelectAll();
}

function renderExtracted() {
  const wrap = byId('extractedRows');

  if (!state.extracted.length) {
    wrap.innerHTML = '<p class="md-state">No extracted values were found for this record.</p>';
    return;
  }

  wrap.innerHTML = state.extracted
    .map((field) => {
      const found = field.value !== null && field.value !== undefined && field.value !== '';
      const confidence = Number(field.confidence) || 0;
      const tone = confidence >= 90 ? 'ok' : confidence >= 70 ? 'warn' : 'low';

      const suggested = field.suggestedValue
        ? `<span class="wk-field__suggest">${escapeHtml(field.suggestedValue)}</span>`
        : `<select class="md-select" data-field="${escapeHtml(field.key)}" aria-label="Suggested value for ${escapeHtml(
            field.field
          )}">
             <option value="">Select value…</option>
             ${(field.suggestions || []).map((suggestion) => `<option value="${escapeHtml(suggestion)}">${escapeHtml(suggestion)}</option>`).join('')}
           </select>`;

      const valueCell = found
        ? `<input class="md-cell-input wk-field__input" type="text" data-field="${escapeHtml(field.key)}" value="${escapeHtml(
            field.value
          )}" aria-label="${escapeHtml(field.field)}" ${config.useMocks ? '' : 'readonly'}>`
        : `<span class="wk-field__missing">${icon('alert')}Not found</span>`;

      return `
        <div class="wk-field">
          <div class="wk-field__h">
            <span class="wk-field__label">${escapeHtml(field.field)}</span>
            ${config.useMocks ? `<span class="wk-field__conf wk-field__conf--${tone}">${confidence ? `${confidence}%` : '—'}</span>` : ''}
          </div>
          ${valueCell}
          ${config.useMocks ? `<div class="wk-field__foot">
            <span class="wk-field__hint">Suggested</span>
            ${suggested}
          </div>` : ''}
        </div>`;
    })
    .join('');
}

function renderSourceDocument() {
  const document = state.sourceDocument;
  if (!document) return;

  const pageCount = Math.max(1, document.pageCount || 1);
  state.docPage = Math.min(Math.max(1, state.docPage), pageCount);

  setText(byId('docFileName'), document.fileName);
  setText(byId('docPageLabel'), config.useMocks ? `${state.docPage}/${pageCount}` : `p.${document.page}`);
  setText(byId('docPageCount'), config.useMocks ? `Page ${state.docPage} of ${pageCount}` : `Page ${document.page}`);
}

function updateSelectAll() {
  const checkboxes = qsa('#assetRows tr[data-asset-id] .md-check');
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
async function loadAssets() {
  const tbody = byId('assetRows');
  setBusy(tbody, true);

  try {
    const { items } = await services.assets.list(projectId, {
      status: state.filter,
      search: state.search,
    });

    state.assets = items;
    renderRows();
  } catch (error) {
    tbody.innerHTML = `<tr><td colspan="12" class="md-state md-state--error">${escapeHtml(
      error.message || 'Unable to load extracted assets.'
    )}</td></tr>`;
  } finally {
    setBusy(tbody, false);
  }
}

function currentAsset() {
  return state.assets.find((asset) => asset.id === state.selectedAssetId) || null;
}

async function loadAssetDetail(assetId) {
  state.selectedAssetId = assetId;

  try {
    const [fields, document] = await Promise.all([
      services.extraction.getExtractedValues(assetId),
      services.extraction.getSourceDocument(assetId),
    ]);

    if (state.selectedAssetId !== assetId) return;

    state.extracted = fields;
    state.sourceDocument = document;
    state.docPage = document.page || 1;

    renderExtracted();
    renderSourceDocument();
  } catch (error) {
    console.error('Unable to load the extracted values.', error);
    byId('extractedRows').innerHTML = `<p class="md-state md-state--error">${escapeHtml(
      error.message || 'Unable to load the extracted values.'
    )}</p>`;
  }
}

function findRow(assetId) {
  return qsa('#assetRows tr[data-asset-id]').find((row) => row.dataset.assetId === assetId) || null;
}

async function selectRow(assetId) {
  const row = findRow(assetId);
  state.selectedIds.add(assetId);

  if (row) {
    row.setAttribute('aria-selected', 'true');
    const checkbox = qs('.md-check', row);
    if (checkbox) checkbox.checked = true;
  }

  updateSelectAll();
  await loadAssetDetail(assetId);
}

/* --------------------------------------------------------------------------
   Row actions
   -------------------------------------------------------------------------- */
async function handleApprove() {
  const asset = currentAsset();
  if (!asset) return;

  const button = byId('btnApprove');
  button.disabled = true;

  try {
    const updated = await services.assets.approve(asset.id);
    Object.assign(asset, updated);
    await loadAssets();
    flashButton(button, 'Approved');
  } catch (error) {
    console.error('Unable to approve the asset.', error);
  } finally {
    button.disabled = false;
  }
}

async function handleMarkDuplicate() {
  const asset = currentAsset();
  if (!asset) return;

  const button = byId('btnMarkDuplicate');
  button.disabled = true;

  try {
    const updated = await services.assets.markDuplicate(asset.id);
    Object.assign(asset, updated);
    await loadAssets();
    flashButton(button, 'Marked');
  } catch (error) {
    console.error('Unable to mark the asset as duplicate.', error);
  } finally {
    button.disabled = false;
  }
}

async function handleImport() {
  const selected = [...state.selectedIds];
  const assetIds = selected.length
    ? selected
    : state.assets.filter((asset) => asset.validationStatus === 'valid').map((asset) => asset.id);

  if (!assetIds.length) return;

  const button = byId('btnImport');
  button.disabled = true;

  try {
    const result = await services.assets.importToMaximo(projectId, assetIds);
    flashButton(button, `Imported ${formatNumber(result.imported)}`);
  } catch (error) {
    console.error('Unable to import assets into Maximo.', error);
  } finally {
    button.disabled = false;
  }
}

async function handleExportReport() {
  const button = byId('btnExportReport');
  button.disabled = true;

  try {
    const report = await services.assets.exportReviewReport(projectId, {
      status: state.filter,
      search: state.search,
    });

    const blob =
      report.content instanceof Blob
        ? report.content
        : new Blob([report.content], { type: report.mimeType || 'text/csv;charset=utf-8' });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = report.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    flashButton(button, 'Report downloaded');
  } catch (error) {
    console.error('Unable to export the review report.', error);
  } finally {
    button.disabled = false;
  }
}

/* --------------------------------------------------------------------------
   Events
   -------------------------------------------------------------------------- */
function wireEvents() {
  byId('assetRows').addEventListener('click', async (event) => {
    const row = event.target.closest('tr[data-asset-id]');
    if (!row) return;
    if (event.target.closest('button') || event.target.matches('input[type="checkbox"]')) return;

    const { assetId } = row.dataset;

    if (state.selectedIds.has(assetId)) {
      state.selectedIds.delete(assetId);
      row.removeAttribute('aria-selected');
      const checkbox = qs('.md-check', row);
      if (checkbox) checkbox.checked = false;
      updateSelectAll();
      return;
    }

    await selectRow(assetId);
  });

  byId('assetRows').addEventListener('change', async (event) => {
    if (!event.target.matches('input[type="checkbox"]')) return;

    const row = event.target.closest('tr[data-asset-id]');
    if (!row) return;

    const { assetId } = row.dataset;

    if (event.target.checked) {
      await selectRow(assetId);
    } else {
      state.selectedIds.delete(assetId);
      row.removeAttribute('aria-selected');
      updateSelectAll();
    }
  });

  byId('selectAll').addEventListener('change', (event) => {
    const checked = event.target.checked;

    qsa('#assetRows tr[data-asset-id]').forEach((row) => {
      const checkbox = qs('.md-check', row);
      if (checkbox) checkbox.checked = checked;

      if (checked) {
        state.selectedIds.add(row.dataset.assetId);
        row.setAttribute('aria-selected', 'true');
      } else {
        state.selectedIds.delete(row.dataset.assetId);
        row.removeAttribute('aria-selected');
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
      loadAssets();
    });
  });

  byId('assetSearch').addEventListener(
    'input',
    debounce(() => {
      state.search = byId('assetSearch').value.trim();
      state.selectedIds.clear();
      loadAssets();
    }, 250)
  );

  byId('extractedRows').addEventListener('change', async (event) => {
    const control = event.target.closest('.md-cell-input, select[data-field]');
    if (!control || state.selectedAssetId === null) return;

    const field = control.dataset.field;
    const value = control.value.trim();

    try {
      const updated = await services.assets.updateField(state.selectedAssetId, field, value || null);
      const asset = currentAsset();
      if (asset) Object.assign(asset, updated);

      const entry = state.extracted.find((item) => item.key === field);
      if (entry) {
        entry.value = value || null;
        entry.suggestedValue = value || null;
      }

      await loadAssets();
      renderExtracted();
    } catch (error) {
      console.error('Unable to update the field.', error);
    }
  });

  byId('btnEditField').addEventListener('click', () => {
    const control = qs('#extractedRows .md-cell-input') || qs('#extractedRows select[data-field]');
    if (control) control.focus();
  });

  byId('btnApprove').addEventListener('click', handleApprove);
  byId('btnMarkDuplicate').addEventListener('click', handleMarkDuplicate);
  byId('btnImport').addEventListener('click', handleImport);
  byId('btnExportReport').addEventListener('click', handleExportReport);

  byId('prevDoc').addEventListener('click', () => {
    if (!state.sourceDocument) return;
    const pageCount = Math.max(1, state.sourceDocument.pageCount || 1);
    state.docPage = state.docPage > 1 ? state.docPage - 1 : pageCount;
    renderSourceDocument();
  });

  byId('nextDoc').addEventListener('click', () => {
    if (!state.sourceDocument) return;
    const pageCount = Math.max(1, state.sourceDocument.pageCount || 1);
    state.docPage = state.docPage < pageCount ? state.docPage + 1 : 1;
    renderSourceDocument();
  });

  byId('highlightToggle').addEventListener('change', (event) => {
    const preview = qs('.pg-doc');
    if (preview) preview.dataset.highlight = event.target.checked ? 'on' : 'off';
  });
}

/* --------------------------------------------------------------------------
   Bootstrap
   -------------------------------------------------------------------------- */
async function init() {
  if (!requireAuth()) return;
  initThemePicker();
  initSignOut();
  wireEvents();
  // opened as a layer over a running Intake page: going back to Intake closes the layer, so that page keeps its run
  if (window.parent !== window && window.parent.closeReviewLayer) {
    document.addEventListener('click', (event) => {
      if (!event.target.closest('a[href="document-intake.html"]')) return;
      event.preventDefault();
      window.parent.closeReviewLayer();
    });
  }
  if (!config.useMocks) {
    for (const id of ['btnEditField', 'btnMarkDuplicate', 'btnApprove', 'btnImport', 'prevDoc', 'nextDoc', 'highlightToggle']) {
      byId(id).disabled = true;
      byId(id).title = 'Unavailable for these extracted records';
    }
    qs('.pg-doc').innerHTML = '<p class="md-state">Source document previews are unavailable for these extracted records.</p>';
    // swap the design's data headers for the backend's, keeping the select-all and actions cells
    const head = qs('.md-table thead tr');
    [...head.children].slice(1, -1).forEach((cell) => cell.remove());
    head.lastElementChild.insertAdjacentHTML('beforebegin', BACKEND_COLUMNS.map(([label]) => `<th>${label}</th>`).join(''));
  }

  try {
    const [project, summary] = await Promise.all([
      services.projects.getProject(projectId),
      services.extraction.getReviewSummary(projectId),
    ]);

    renderProject(project);
    state.summary = summary;
    renderSummary(summary);

    await loadAssets();

    const initial = state.assets.find((asset) => asset.tag === 'P-101') || state.assets[0];
    if (initial) await selectRow(initial.id);
  } catch (error) {
    console.error('Unable to load the extraction review screen.', error);
    byId('assetRows').innerHTML = `<tr><td colspan="12" class="md-state md-state--error">${escapeHtml(
      error.message || 'Unable to load the extraction review data.'
    )}</td></tr>`;
  }
}

init();
