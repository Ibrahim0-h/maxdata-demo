import '../../styles/pages/document-intake.css';

import { services } from '../../services';
import { byId, debounce, escapeHtml, qsa, setBusy, setText } from '../shared/dom';
import { formatCount, formatEta, formatNumber } from '../shared/format';
import { icon } from '../shared/icons';
import { initSignOut, requireAuth } from '../shared/auth';
import { renderBundleHeader } from '../shared/bundle-header';
import { renderLocationTree } from '../shared/location-tree';
import { initTabs } from '../shared/tabs';
import { initThemePicker } from '../shared/theme';

const state = {
  view: null,
  folders: [],
  documents: [],
  selectedFolderId: null,
  expandedFolders: new Set(),
  scan: null,
  filterLocations: null,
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

// tab + body; fill and stroke come from the stylesheet
function folderIcon(svgId) {
  const id = svgId ? ` id="${svgId}"` : '';

  return `<svg class="in-fd__ic"${id} viewBox="0 0 36 30" aria-hidden="true">
    <path d="M2 5a2 2 0 0 1 2-2h9l3 3h16a2 2 0 0 1 2 2v3H2z"/>
    <path d="M2 9h32v17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/>
  </svg>`;
}

function renderSummary(fileCount, folderCount) {
  setText(byId('kFolders'), folderCount === undefined ? '—' : formatNumber(folderCount));
  setText(byId('fdCount'), folderCount === undefined ? '' : formatCount(folderCount, 'folder'));
  setText(byId('kFiles'), formatNumber(fileCount));
  // no classification in the demo data
  ['kClassified', 'kClassifiedPct', 'kReady', 'kReadyPct', 'kExceptions', 'kExceptionsPct', 'kEta'].forEach((id) => setText(byId(id), '—'));
}

const bundleFolder = (project) => ({ id: '', name: project.id, fileCount: project.counts.files, types: [], children: [] });

function renderFolderList() {
  const list = byId('folderList');
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset : {};
  const renderFolder = (folder, project) => {
    const root = folder.id === '';
    const active = project === state.view.project;
    const expandable = root || folder.children.length > 0;
    const expanded = active && state.expandedFolders.has(folder.id);
    const title = root ? project.name : folder.name;
    return `
      <div role="listitem">
        <button class="in-fd" data-folder-id="${escapeHtml(folder.id)}" data-bundle-id="${escapeHtml(project.id)}"
          aria-current="${active && folder.id === state.selectedFolderId}"
          ${expandable ? `aria-expanded="${expanded}"` : ''}>
          ${folderIcon()}
          <span class="in-fd__t">
            <b title="${escapeHtml(root ? title : folder.id)}">${escapeHtml(title)}</b>
            <span>${root ? `${escapeHtml(project.id)} · ` : ''}${formatCount(folder.fileCount, 'file')}</span>
          </span>
          ${expandable ? icon(expanded ? 'chev-d' : 'chev-r') : ''}
        </button>
        ${folder.children.length && expanded ? `<div class="in-fd__children" role="list">${folder.children.map((child) => renderFolder(child, project)).join('')}</div>` : ''}
      </div>`;
  };

  list.innerHTML = services.bundles.list.map((project) =>
    renderFolder(project === state.view.project ? state.folders[0] : bundleFolder(project), project)
  ).join('');
  qsa('.in-fd', list).find(({ dataset }) =>
    dataset.folderId === focused.folderId && dataset.bundleId === focused.bundleId
  )?.focus();
  setBusy(list, false);
}

function renderDetail() {
  const folder = selectedFolder();
  if (!folder) return;

  byId('dtIcon').outerHTML = folderIcon('dtIcon');
  // parents as a breadcrumb, each name isolated so Arabic segments keep their order
  const parents = folder.id.split('/').slice(0, -1);
  byId('dtPath').innerHTML = parents.map((name) => `<bdi>${escapeHtml(name)}</bdi>`).join('<span aria-hidden="true">/</span>');
  byId('dtPath').hidden = !parents.length;
  setText(byId('dtTitle'), folder.name);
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
  byId('btnScan').disabled = state.view.loading || state.scan.scanning;
  byId('btnExtract').disabled = state.view.loading || state.scan.scanning;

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
  setText(byId('qCount'), formatNumber(folder.children.length + documents.length));

  const folderRows = folder.children.map((child) => `
    <tr data-open-folder="${escapeHtml(child.id)}">
      <td><button type="button" class="md-btn md-btn--ghost">${icon('folder')}${escapeHtml(child.name)}</button></td>
      <td>Folder</td>
      <td colspan="5">${formatCount(child.fileCount, 'file')}</td>
    </tr>`).join('');
  const fileRows = documents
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
  const message = state.view.loading ? 'Loading files…' : 'No documents in this folder yet.';
  queue.innerHTML = (folderRows + fileRows) || `<tr><td colspan="7" class="md-state">${message}</td></tr>`;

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
    .join('') || `<p class="md-state">${message}</p>`;
}

/* --------------------------------------------------------------------------
   Data loading
   -------------------------------------------------------------------------- */
async function loadDocuments(folderId) {
  const view = state.view;
  const documents = await services.documents.listByFolder(folderId, view.project);
  if (state.view !== view || state.selectedFolderId !== folderId) return;
  state.documents = documents;
  renderDocuments();
}

async function selectFolder(folderId, expand = true) {
  state.selectedFolderId = folderId;
  if (expand) {
    const parts = folderId.split('/');
    state.expandedFolders.add('');
    parts.forEach((_, index) => state.expandedFolders.add(parts.slice(0, index + 1).join('/')));
  }
  state.documents = [];

  renderFolderList();
  renderDetail();
  await loadDocuments(folderId);
}

async function openBundle(project, restoreScan = false) {
  if (state.view?.project === project) return;
  const view = { project, loading: true };
  state.view = view;
  services.bundles.select(project);
  state.stopScanWatch?.();
  state.stopScanWatch = null;
  state.scan = { scanning: false, folders: [] };
  state.folders = [bundleFolder(project)];
  state.selectedFolderId = '';
  state.expandedFolders.clear();
  state.documents = [];
  state.filterLocations = null;
  byId('locationSearch').value = '';
  const locations = byId('locations');
  locations.innerHTML = '<p class="md-state">Loading locations…</p>';
  setText(byId('locationCount'), formatNumber(project.counts.locations));
  renderBundleHeader(project);
  renderSummary(project.counts.files);
  renderFolderList();
  renderDetail();

  const [folders, scan, rows] = await Promise.all([
    services.folders.listByProject(project),
    services.intake.getScanStatus(project),
    services.locations.list(project),
  ]);
  if (state.view !== view) return;

  view.loading = false;
  state.folders = folders;
  state.scan = scan;
  state.filterLocations = renderLocationTree(locations, rows);
  if (byId('locationSearch').value) state.filterLocations(byId('locationSearch').value);
  renderSummary(project.counts.files, services.folders.countFolders(folders));
  const folderId = restoreScan ? findFolder(scan.folders[0]?.id)?.id || '' : '';
  await selectFolder(folderId, !restoreScan || Boolean(folderId));
  if (state.view === view && scan.scanning) startWatchingScan();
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
  const view = state.view;
  const folder = selectedFolder();
  if (!folder) return;

  const status = await start(folder);
  if (state.view !== view) return;
  await handleScanStatus(status);
  if (state.view === view) startWatchingScan();
}

/* --------------------------------------------------------------------------
   Events
   -------------------------------------------------------------------------- */
function wireEvents() {
  state.tabs = initTabs();

  byId('folderList').addEventListener('click', (event) => {
    const button = event.target.closest('.in-fd');
    if (!button) return;

    const { bundleId, folderId } = button.dataset;
    if (bundleId !== state.view.project.id) {
      openBundle(services.bundles.list.find((project) => project.id === bundleId));
      return;
    }
    if (state.view.loading) return;
    if (folderId === state.selectedFolderId) {
      if (!button.hasAttribute('aria-expanded')) return;
      if (state.expandedFolders.has(folderId)) state.expandedFolders.delete(folderId);
      else state.expandedFolders.add(folderId);
      renderFolderList();
      return;
    }
    selectFolder(folderId);
  });

  byId('btnClassify').addEventListener('click', () => {
    state.tabs.select(byId('tb-locations'));
  });

  byId('btnScan').addEventListener('click', () => runScan((folder) => services.intake.startFolderScan(folder.id)));

  byId('queue').addEventListener('click', (event) => {
    const folder = event.target.closest('[data-open-folder]');
    if (folder) {
      selectFolder(folder.dataset.openFolder);
      return;
    }
    const button = event.target.closest('[data-extract-file]');
    if (button) runScan((folder) => services.intake.startFileScan(folder.id, button.dataset.extractFile));
  });

  byId('btnExtract').addEventListener('click', () => {
    window.location.href = 'extraction-review.html';
  });

  const search = byId('locationSearch');
  search.addEventListener('input', debounce(() => state.filterLocations?.(search.value)));
}

/* --------------------------------------------------------------------------
   Bootstrap
   -------------------------------------------------------------------------- */
async function init() {
  if (!requireAuth()) return;
  initThemePicker();
  initSignOut();
  wireEvents();
  window.addEventListener('pageshow', (event) => {
    const project = event.persisted && services.bundles.stored();
    if (project) openBundle(project, true);
  });
  await openBundle(services.bundles.current, true);
}

init();
