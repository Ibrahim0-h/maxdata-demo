import '../../styles/pages/document-intake.css';

import { services } from '../../services';
import { byId, escapeHtml, qsa, setBusy, setText } from '../shared/dom';
import { formatCount, formatEta, formatNumber } from '../shared/format';
import { icon } from '../shared/icons';
import { initSignOut, requireAuth } from '../shared/auth';
import { initBundlePicker } from '../shared/bundle-picker';
import { initTabs } from '../shared/tabs';
import { initThemePicker } from '../shared/theme';

const state = {
  folders: [],
  documents: [],
  selectedFolderId: null,
  expandedFolders: new Set(),
  scan: { scanning: false, etaSeconds: 0, result: null, folders: [] },
  tabs: null,
  stopScanWatch: null,
};

const STEP_NUMBERS = {
  stepSelect: 1,
  stepIngest: 2,
  stepClassify: 3,
  stepExtract: 4,
};

/* --------------------------------------------------------------------------
   Renderers
   -------------------------------------------------------------------------- */
function findFolder(id, folders = state.folders) {
  for (const folder of folders) {
    if (folder.id === id) return folder;
    const child = findFolder(id, folder.children);
    if (child) return child;
  }
  return null;
}

function selectedFolder() {
  return findFolder(state.selectedFolderId);
}

function folderIcon(folder, svgId) {
  const color = escapeHtml(folder.color);
  const id = svgId ? ` id="${svgId}"` : '';

  return `<svg class="in-fd__ic"${id} viewBox="0 0 36 30" aria-hidden="true">
    <path d="M2 5a2 2 0 0 1 2-2h9l3 3h16a2 2 0 0 1 2 2v3H2z" fill="${color}" opacity=".7"/>
    <path d="M2 9h32v17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="${color}"/>
    <path d="M2 9h32v3H2z" fill="#fff" opacity=".18"/>
  </svg>`;
}

function renderSummary(summary) {
  setText(byId('kFolders'), formatNumber(summary.folderCount));
  setText(byId('kFiles'), formatNumber(summary.totalFiles));
  // no classification in the demo data
  ['kClassified', 'kClassifiedPct', 'kReady', 'kReadyPct', 'kExceptions', 'kExceptionsPct', 'kEta'].forEach((id) => setText(byId(id), '—'));
}

function renderFolderList() {
  const list = byId('folderList');
  const renderFolders = (folders) => folders.map((folder) => {
    const children = folder.children;
    const expanded = state.expandedFolders.has(folder.id);
    return `
      <div role="listitem">
        <button class="in-fd" data-folder-id="${escapeHtml(folder.id)}"
          aria-current="${folder.id === state.selectedFolderId}"
          ${children.length ? `aria-expanded="${expanded}"` : ''}>
          ${folderIcon(folder)}
          <span class="in-fd__t">
            <b title="${escapeHtml(folder.id)}">${escapeHtml(folder.name)}</b>
            <span>${formatCount(folder.fileCount, 'file')}</span>
          </span>
          ${children.length ? icon(expanded ? 'chev-d' : 'chev-r') : ''}
        </button>
        ${children.length && expanded ? `<div class="in-fd__children" role="list">${renderFolders(children)}</div>` : ''}
      </div>`;
  }).join('');

  list.innerHTML = renderFolders(state.folders);
  setText(byId('fdCount'), formatCount(services.folders.countFolders(state.folders), 'folder'));
  setBusy(list, false);
}

function renderDetail() {
  const folder = selectedFolder();
  if (!folder) return;

  byId('dtIcon').outerHTML = folderIcon(folder, 'dtIcon');
  setText(byId('dtTitle'), folder.id.includes('/') ? folder.id : folder.name);
  setText(byId('dtFiles'), `${formatCount(folder.fileCount, 'file')} including subfolders`);
  setText(byId('dtTypes'), folder.types.join(', '));

  renderSteps(folder);
  renderProgress();
  renderDocuments();
}

function setStepState(id, status) {
  const step = byId(id);
  if (!step) return;

  step.classList.toggle('done', status === 'done');
  step.classList.toggle('active', status === 'active');

  const dot = step.querySelector('.in-dot');
  if (!dot) return;

  if (status === 'done') dot.innerHTML = icon('check');
  else dot.textContent = String(STEP_NUMBERS[id]);
}

function renderSteps(folder) {
  const snapshot = state.scan.folders.find((item) => item.id === folder.id);
  const result = snapshot ? state.scan.result : null;
  setStepState('stepSelect', 'done');
  setStepState('stepIngest', 'done');
  setStepState('stepClassify', result ? 'done' : snapshot && state.scan.scanning ? 'active' : '');
  setStepState('stepExtract', result ? 'done' : '');
  setText(byId('s1'), folder.name);
  setText(byId('s2'), `${formatCount(folder.fileCount, 'file')} uploaded`);
  setText(byId('s3'), result ? formatCount(result.assets_extracted, 'asset') : snapshot && state.scan.scanning ? 'Extracting…' : 'Not started');
  setText(byId('s4'), result ? `${formatNumber(result.locations_extracted)} locations saved` : 'Not started');
}

function renderProgress() {
  const folder = selectedFolder();
  byId('btnScan').disabled = state.scan.scanning;
  byId('btnExtract').disabled = state.scan.scanning;

  const snapshot = state.scan.folders.find((item) => item.id === folder.id);
  const running = snapshot && state.scan.scanning;
  const result = snapshot ? state.scan.result : null;
  const progress = snapshot ? snapshot.scanProgress : 0;
  byId('pBar').firstElementChild.style.width = `${progress}%`;
  byId('pBar').setAttribute('aria-valuenow', String(progress));
  setText(byId('pPct'), `${progress}%`);
  // second bar = the file being processed; hidden when idle
  byId('pFileProg').hidden = !running;
  if (running) {
    byId('pFileBar').firstElementChild.style.width = `${snapshot.fileProgress}%`;
    byId('pFileBar').setAttribute('aria-valuenow', String(snapshot.fileProgress));
    setText(byId('pFilePct'), `${snapshot.fileProgress}%`);
  }
  setText(byId('pTitle'), running ? 'Extracting files…' : result ? 'Extraction complete' : 'Ready for extraction');
  setText(
    byId('pFile'),
    running
      ? snapshot.currentFile
      : result
        ? `${formatCount(result.files_total, 'file')} checked · ${formatNumber(result.locations_extracted)} locations saved`
        : 'Extract this folder to create assets and locations'
  );
  qsa('[data-extract-file]').forEach((button) => (button.disabled = state.scan.scanning));
  setText(byId('pEta'), running ? formatEta(state.scan.etaSeconds) : '');
  setText(byId('projStatus'), state.scan.scanning ? 'Extraction in progress' : 'Ready');
  setText(byId('projSub'), state.scan.scanning ? 'Processing uploaded documents…' : 'Browse documents and extracted locations');
  // result, e.g. {"files_total": 31, "assets_extracted": 35, "locations_extracted": 0}
  const counts = result ? [['Files', result.files_total], ['Assets', result.assets_extracted], ['Locations', result.locations_extracted]] : [];
  byId('processingResults').hidden = !counts.length;
  byId('processingResults').innerHTML = counts.length
    ? `<div class="in-result">${counts.map(([label, count]) => `<span><b>${formatNumber(count)}</b>${label}</span>`).join('')}</div>`
    : '';
}

function statusCell(status) {
  if (status === 'Processing') return `<span class="in-st st-proc">${icon('spin')}Processing</span>`;
  if (status === 'Queued') return `<span class="in-st st-queue">${icon('circle')}Queued</span>`;
  return `<span class="in-st st-done">${icon('check-c')}${escapeHtml(status)}</span>`;
}

function renderDocuments() {
  const folder = selectedFolder();
  if (!folder) return;

  const documents = state.documents;
  const queue = byId('queue');
  setText(byId('qCount'), formatNumber(documents.length));

  if (!documents.length) {
    const message = folder.children.length
      ? 'No files directly in this folder. Select a child folder to see its files.'
      : 'No documents in this folder yet.';
    queue.innerHTML = `<tr><td colspan="7" class="md-state">${message}</td></tr>`;
    byId('thumbs').innerHTML = `<p class="md-state">${message}</p>`;
    return;
  }

  queue.innerHTML = documents
    .map(
      (document) => `
      <tr>
        <td>${escapeHtml(document.name)}</td>
        <td><span class="in-type t-${escapeHtml(document.type)}">${escapeHtml(document.type.toUpperCase())}</span></td>
        <td>${escapeHtml(document.size)}</td>
        <td>${statusCell(document.status)}</td>
        <td>${escapeHtml(document.classification)}</td>
        <td>${escapeHtml(document.updatedAt)}</td>
        <td class="c-act">
          <button class="md-btn md-btn--icon md-btn--ghost" data-extract-file="${escapeHtml(document.name)}" title="Extract only this file" aria-label="Extract ${escapeHtml(
            document.name
          )}"${state.scan.scanning ? ' disabled' : ''}>${icon('doc-check')}</button>
        </td>
      </tr>`
    )
    .join('');

  byId('thumbs').innerHTML = documents
    .map(
      (document) => `
      <div class="in-thumb">
        <svg viewBox="0 0 130 90" aria-hidden="true">
          <rect x="30" y="8" width="70" height="82" fill="#fff" stroke="#c9d1db"/>
          <g stroke="#aab4c2" stroke-width="2"><path d="M38 20h44M38 28h54M38 36h50M38 44h40"/></g>
          <rect x="38" y="54" width="54" height="26" fill="none" stroke="#c9d1db"/>
        </svg>
        <div><span class="in-type t-${escapeHtml(document.type)}">${escapeHtml(
        document.type.toUpperCase()
      )}</span>${escapeHtml(document.name)}</div>
      </div>`
    )
    .join('');
}

async function loadLocations() {
  const container = byId('locations');
  const locations = await services.locations.list();
  setText(byId('locationCount'), formatNumber(locations.length));
  const ids = new Set(locations.map((location) => location.id));
  const children = new Map();
  for (const location of locations) {
    const parent = ids.has(location.parent) ? location.parent : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(location);
  }
  const render = (parent) => `<ul class="wk-locations">${(children.get(parent) || []).map((location) => {
    const label = `<b>${escapeHtml(location.id)}</b>${location.description ? ` · ${escapeHtml(location.description)}` : ''}<small>${escapeHtml(location.location_code)}</small>`;
    return `<li class="wk-location">${children.has(location.id)
      ? `<details open><summary>${label}</summary>${render(location.id)}</details>`
      : label}</li>`;
  }).join('')}</ul>`;
  container.innerHTML = locations.length ? render(null) : '<p class="md-state">No locations for this bundle yet.</p>';
}

// expand the folder's parents in the tree, then select it
async function revealFolder(folder) {
  const parts = folder.id.split('/');
  state.expandedFolders.add('');
  parts.forEach((_, index) => state.expandedFolders.add(parts.slice(0, index + 1).join('/')));
  await selectFolder(folder.id);
}

/* --------------------------------------------------------------------------
   Data loading
   -------------------------------------------------------------------------- */
async function loadDocuments(folderId) {
  const documents = await services.documents.listByFolder(folderId);
  if (state.selectedFolderId !== folderId) return;
  state.documents = documents;
  renderDocuments();
}

async function selectFolder(folderId) {
  state.selectedFolderId = folderId;
  state.expandedFolders.add(folderId);
  state.documents = [];

  renderFolderList();
  renderDetail();
  await loadDocuments(folderId);
}

/* --------------------------------------------------------------------------
   Scan polling
   -------------------------------------------------------------------------- */
async function handleScanStatus(status) {
  state.scan = status;

  const folder = selectedFolder();
  if (!folder) return;

  renderSteps(folder);
  renderProgress();
  // statuses move every tick: Queued -> Processing -> Extracted
  await loadDocuments(folder.id);
}

function startWatchingScan() {
  if (state.stopScanWatch) state.stopScanWatch();
  state.stopScanWatch = services.intake.watchScan(handleScanStatus);
}

// start = the folder scan or one file's; both report on the selected folder
async function runScan(start) {
  const folder = selectedFolder();
  if (!folder) return;

  await handleScanStatus(await start(folder));
  startWatchingScan();
}

/* --------------------------------------------------------------------------
   Events
   -------------------------------------------------------------------------- */
function wireEvents() {
  state.tabs = initTabs();

  byId('folderList').addEventListener('click', (event) => {
    const button = event.target.closest('.in-fd');
    if (!button) return;

    const { folderId } = button.dataset;
    if (folderId === state.selectedFolderId) {
      if (state.expandedFolders.has(folderId)) state.expandedFolders.delete(folderId);
      else state.expandedFolders.add(folderId);
      renderFolderList();
      Array.from(byId('folderList').querySelectorAll('.in-fd'))
        .find((item) => item.dataset.folderId === folderId)?.focus();
      return;
    }
    selectFolder(folderId).then(() => {
      const current = Array.from(byId('folderList').querySelectorAll('.in-fd'))
        .find((item) => item.dataset.folderId === folderId);
      if (current) current.focus();
    });
  });

  byId('btnClassify').addEventListener('click', () => {
    state.tabs.select(byId('tb-locations'));
  });

  byId('btnScan').addEventListener('click', () => runScan((folder) => services.intake.startFolderScan(folder.id)));

  byId('queue').addEventListener('click', (event) => {
    const button = event.target.closest('[data-extract-file]');
    if (button) runScan((folder) => services.intake.startFileScan(folder.id, button.dataset.extractFile));
  });

  byId('btnExtract').addEventListener('click', () => {
    window.location.href = 'extraction-review.html';
  });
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
  loadLocations();

  const [summary, folders, scan] = await Promise.all([
    services.intake.getSummary(),
    services.folders.listByProject(),
    services.intake.getScanStatus(),
  ]);

  renderSummary(summary);
  state.folders = folders;
  state.scan = scan;

  // back from Review or a reload: open the run's folder, where its progress shows
  await revealFolder(findFolder(scan.folders[0]?.id) || folders[0]);

  if (scan.scanning) startWatchingScan();
}

init();
