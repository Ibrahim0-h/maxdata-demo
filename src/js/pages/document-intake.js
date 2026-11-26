import '../../styles/pages/document-intake.css';

import { config } from '../../config';
import { services } from '../../services';
import { byId, escapeHtml, qs, qsa, setBusy, setText, setWidth } from '../shared/dom';
import { formatCount, formatEta, formatMinutes, formatNumber, percent } from '../shared/format';
import { icon } from '../shared/icons';
import { initSignOut, requireAuth } from '../shared/auth';
import { initTabs } from '../shared/tabs';
import { initThemePicker } from '../shared/theme';
import { initUpload } from './intake-upload';

const projectId = config.defaultProjectId;

const state = {
  projectId,
  folders: [],
  documents: [],
  selectedFolderId: null,
  expandedFolders: new Set(),
  scan: { scanning: false, etaSeconds: 0, folders: [] },
  leftRun: null, // a run this tab left mid-way, from services.intake.leftRun()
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
    const child = findFolder(id, folder.children || []);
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

  if (folder.icon === 'gear') {
    return `<svg class="in-fd__ic"${id} viewBox="0 0 36 30" aria-hidden="true">
      <g transform="translate(6 3)" fill="none" stroke="${color}" stroke-width="3">
        <circle cx="12" cy="12" r="5"/>
        <path d="M12 1v4M12 19v4M1 12h4M19 12h4M4.2 4.2l2.8 2.8M17 17l2.8 2.8M4.2 19.8 7 17M17 7l2.8-2.8"/>
      </g>
    </svg>`;
  }

  return `<svg class="in-fd__ic"${id} viewBox="0 0 36 30" aria-hidden="true">
    <path d="M2 5a2 2 0 0 1 2-2h9l3 3h16a2 2 0 0 1 2 2v3H2z" fill="${color}" opacity=".7"/>
    <path d="M2 9h32v17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="${color}"/>
    <path d="M2 9h32v3H2z" fill="#fff" opacity=".18"/>
  </svg>`;
}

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
  setText(byId('kFolders'), formatNumber(summary.folderCount));
  setText(byId('kFiles'), formatNumber(summary.totalFiles));

  const classifiedPct = percent(summary.classifiedFiles, summary.totalFiles);
  setText(byId('kClassified'), formatNumber(summary.classifiedFiles));
  setText(byId('kClassifiedPct'), `${classifiedPct}%`);
  setWidth(byId('kClassifiedBar'), classifiedPct);

  const readyPct = percent(summary.extractionReadyFiles, summary.totalFiles);
  setText(byId('kReady'), formatNumber(summary.extractionReadyFiles));
  setText(byId('kReadyPct'), `${readyPct}%`);
  setWidth(byId('kReadyBar'), readyPct);

  const exceptionPct = percent(summary.exceptions, summary.totalFiles);
  setText(byId('kExceptions'), formatNumber(summary.exceptions));
  setText(byId('kExceptionsPct'), `${exceptionPct}%`);

  setText(byId('kEta'), formatMinutes(summary.estimatedMinutes));
  if (!config.useMocks) {
    // These metrics are not persisted by the backend.
    ['kClassified', 'kClassifiedPct', 'kReady', 'kReadyPct', 'kExceptions', 'kExceptionsPct', 'kEta'].forEach((id) => setText(byId(id), '—'));
  }
}

function renderFolderList() {
  const list = byId('folderList');
  const renderFolders = (folders) => folders.map((folder) => {
    const children = folder.children || [];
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

  if (!state.folders.length) {
    list.innerHTML = '<p class="md-state">No folders were found for this project.</p>';
  } else {
    list.innerHTML = renderFolders(state.folders);
  }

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
  if (!config.useMocks) {
    const snapshot = state.scan.folders.find((item) => item.id === folder.id);
    const result = snapshot ? state.scan.result : null;
    setStepState('stepSelect', 'done');
    setStepState('stepIngest', 'done');
    setStepState('stepClassify', result ? 'done' : snapshot && state.scan.scanning ? 'active' : '');
    setStepState('stepExtract', result ? 'done' : '');
    setText(byId('s1'), folder.name);
    setText(byId('s2'), `${formatCount(folder.fileCount, 'file')} uploaded`);
    setText(byId('s3'), result ? `${result.rooms_extracted} rooms · ${result.assets_extracted} assets` : snapshot && state.scan.scanning ? 'Extracting…' : 'Not started');
    // a failed locations build leaves locations_extracted at 0; the reason is only in the server log
    setText(byId('s4'), result ? `${result.locations_extracted} locations saved` : 'Not started');
    return;
  }
  const ingested = folder.scanProgress >= 100;
  const classified = folder.fileCount > 0 && folder.classifiedCount >= folder.fileCount;
  const ready = folder.fileCount > 0 && folder.extractionReadyCount >= folder.fileCount;

  setStepState('stepSelect', 'done');
  setStepState('stepIngest', ingested ? 'done' : 'active');
  setStepState('stepClassify', classified ? 'done' : ingested ? 'active' : '');
  setStepState('stepExtract', ready ? 'done' : classified ? 'active' : '');

  setText(byId('s1'), folder.name);
  setText(byId('s2'), `${formatNumber(folder.fileCount)} / ${formatNumber(folder.fileCount)} files`);
  setText(
    byId('s3'),
    `${formatNumber(folder.classifiedCount)} / ${formatNumber(folder.fileCount)} (${percent(
      folder.classifiedCount,
      folder.fileCount
    )}%)`
  );
  setText(
    byId('s4'),
    `${formatNumber(folder.extractionReadyCount)} / ${formatNumber(folder.fileCount)} (${percent(
      folder.extractionReadyCount,
      folder.fileCount
    )}%)`
  );
}

function renderProgress() {
  const folder = selectedFolder();
  byId('btnScan').disabled = !folder || state.scan.scanning;
  byId('btnExtract').disabled = state.scan.scanning;
  if (!folder) {
    Object.keys(STEP_NUMBERS).forEach((id) => setStepState(id, ''));
    setText(byId('s1'), 'Choose a folder');
    setText(byId('s2'), 'No files uploaded');
    setText(byId('s3'), 'Not started');
    setText(byId('s4'), 'Not started');
    setText(byId('dtTitle'), 'Upload documents');
    setText(byId('dtFiles'), 'Upload a file or folder to get started');
    setText(byId('dtTypes'), '');
    setText(byId('projStatus'), 'Ready for upload');
    setText(byId('projSub'), 'No folders uploaded');
    setText(byId('pTitle'), 'Ready for upload');
    setText(byId('pFile'), 'Use + to upload a folder, or choose Upload file');
    setText(byId('pPct'), '0%');
    setText(byId('pEta'), '');
    byId('pBar').firstElementChild.style.width = '0%';
    byId('pBar').setAttribute('aria-valuenow', '0');
    byId('pFileProg').hidden = true;
    byId('queue').innerHTML = '<tr><td colspan="7" class="md-state">No documents uploaded yet.</td></tr>';
    byId('thumbs').innerHTML = '<p class="md-state">No documents uploaded yet.</p>';
    setText(byId('qCount'), '0');
    return;
  }

  if (!config.useMocks) {
    const snapshot = state.scan.folders.find((item) => item.id === folder.id);
    const running = snapshot && state.scan.scanning;
    const result = snapshot ? state.scan.result : null;
    const failure = snapshot ? state.scan.failure : null;
    const progress = snapshot ? snapshot.scanProgress : 0;
    byId('pBar').firstElementChild.style.width = `${progress}%`;
    byId('pBar').setAttribute('aria-valuenow', String(progress));
    setText(byId('pPct'), `${progress}%`);
    // second bar = the file being processed; hidden when idle and while the locations are built (no filename)
    const fileProgress = running && snapshot.currentFile ? snapshot.fileProgress : null;
    byId('pFileProg').hidden = fileProgress === null;
    if (fileProgress !== null) {
      byId('pFileBar').firstElementChild.style.width = `${fileProgress}%`;
      byId('pFileBar').setAttribute('aria-valuenow', String(fileProgress));
      setText(byId('pFilePct'), `${fileProgress}%`);
    }
    const left = !snapshot && state.leftRun?.folderId === folder.id ? state.leftRun : null;
    const leftAt = left && new Date(left.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setText(byId('pTitle'), failure ? 'Extraction failed' : running ? 'Extracting files…' : result ? 'Extraction complete' : left ? 'Extraction may still be running' : 'Ready for extraction');
    setText(
      byId('pFile'),
      failure ||
        (running
          ? snapshot.currentFile || 'Building locations…'
          : result
            ? `${formatCount(result.files_total, 'file')} checked · ${result.locations_extracted} locations saved`
            : left
              ? `${left.path || 'Upload root'} started at ${leftAt}; this page was left, so its live progress was lost`
              : 'Extract this folder to create assets and locations')
    );
    qsa('[data-extract-file]').forEach((button) => (button.disabled = state.scan.scanning));
    setText(byId('pEta'), running ? formatEta(state.scan.etaSeconds) : '');
    setText(byId('projStatus'), state.scan.scanning ? 'Extraction in progress' : 'Ready');
    setText(byId('projSub'), state.scan.scanning ? 'Processing uploaded documents…' : 'Browse documents and extracted locations');
    // completed event, e.g. {"files_total": 3, "rooms_extracted": 0, "assets_extracted": 35, "locations_extracted": 395, "failed_files": ["a.dwg"]}
    const counts = result
      ? [['Files', result.files_total], ['Rooms', result.rooms_extracted], ['Assets', result.assets_extracted], ['Locations', result.locations_extracted], ['Failed', result.failed_files.length]]
      : [];
    // failed_files = names only, e.g. ["Fire/SV42-001.pdf"]; the errors are in the server log
    const errors = result ? result.failed_files.map((name) => `${name}: extraction failed, see the server log`) : [];
    if (failure) errors.push(failure);
    byId('processingResults').hidden = !counts.length && !errors.length;
    byId('processingResults').innerHTML =
      (counts.length
        ? `<div class="in-result">${counts
          .map(([label, count]) => `<span${label === 'Failed' && count ? ' class="in-result--bad"' : ''}><b>${formatNumber(count)}</b>${label}</span>`)
          .join('')}</div>`
        : '') + errors.map((error) => `<p class="md-state--error">${escapeHtml(error)}</p>`).join('');
    return;
  }

  const complete = folder.scanProgress >= 100;
  const progress = Math.round(folder.scanProgress);
  const bar = byId('pBar');

  bar.firstElementChild.style.width = `${progress}%`;
  bar.setAttribute('aria-valuenow', String(progress));

  setText(byId('pPct'), `${progress}%`);
  setText(byId('pTitle'), complete ? 'Scan complete' : 'Scanning files…');
  setText(
    byId('pFile'),
    complete
      ? `All ${formatNumber(folder.fileCount)} files scanned and indexed`
      : `Scanning and indexing: ${folder.currentFile || '…'}`
  );
  setText(byId('pEta'), complete ? 'Done' : formatEta(state.scan.etaSeconds));

  const scanning = Boolean(state.scan.scanning);
  setText(byId('projStatus'), scanning ? 'Scanning in progress' : 'Scanning complete');
  setText(byId('projSub'), scanning ? 'Ingesting project documents…' : 'All folders ingested');

  const ring = qs('#ring .seg');
  if (ring) ring.style.animationPlayState = scanning ? 'running' : 'paused';

  byId('btnExtract').disabled = scanning;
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
    const message = folder.children?.length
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
          ${config.useMocks
            ? `<button class="md-btn md-btn--icon md-btn--ghost" disabled title="File actions are unavailable" aria-label="Actions for ${escapeHtml(
              document.name
            )}">${icon('dots-v')}</button>`
            : `<button class="md-btn md-btn--icon md-btn--ghost" data-extract-file="${escapeHtml(document.name)}" title="Extract only this file" aria-label="Extract ${escapeHtml(
              document.name
            )}"${state.scan.scanning ? ' disabled' : ''}>${icon('doc-check')}</button>`}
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
  container.innerHTML = '<p class="md-state">Loading locations…</p>';
  byId('btnRefreshLocations').disabled = true;
  try {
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
      const label = `<b>${escapeHtml(location.id)}</b> · ${escapeHtml(location.name)}<small>Level ${escapeHtml(location.level)}</small>`;
      const description = location.description ? `<p>${escapeHtml(location.description)}</p>` : '';
      return `<li class="wk-location">${children.has(location.id)
        ? `<details open><summary>${label}</summary>${description}${render(location.id)}</details>`
        : `${label}${description}`}</li>`;
    }).join('')}</ul>`;
    container.innerHTML = locations.length ? render(null) : '<p class="md-state">No locations extracted yet. Extract a folder to build the location hierarchy.</p>';
  } catch (error) {
    container.innerHTML = `<p class="md-state md-state--error">${escapeHtml(error.message)}</p>`;
    setText(byId('locationCount'), '—');
  } finally {
    byId('btnRefreshLocations').disabled = false;
  }
}

async function refreshAfterUpload(path) {
  const [folders, summary] = await Promise.all([
    services.folders.listByProject(projectId), services.intake.getSummary(projectId),
  ]);
  state.folders = folders;
  renderSummary(summary);
  const folder = findFolder(path) || state.folders[0];
  if (folder) await revealFolder(folder);
  else renderFolderList();
}

// expand the folder's parents in the tree, then select it
async function revealFolder(folder) {
  const parts = folder.id.split('/');
  parts.forEach((_, index) => state.expandedFolders.add(parts.slice(0, index + 1).join('/')));
  await selectFolder(folder.id);
}

/* --------------------------------------------------------------------------
   Data loading
   -------------------------------------------------------------------------- */
function syncFolderProgress(status) {
  (status.folders || []).forEach((snapshot) => {
    const folder = findFolder(snapshot.id);
    if (!folder) return;
    folder.scanProgress = snapshot.scanProgress;
    folder.currentFile = snapshot.currentFile;
  });
}

async function loadDocuments(folderId) {
  byId('queue').innerHTML = '<tr><td colspan="7" class="md-state">Loading documents…</td></tr>';

  try {
    const documents = await services.documents.listByFolder(folderId);
    if (state.selectedFolderId !== folderId) return;
    state.documents = documents;
    renderDocuments();
  } catch (error) {
    if (state.selectedFolderId !== folderId) return;
    byId('queue').innerHTML = `<tr><td colspan="7" class="md-state md-state--error">${escapeHtml(
      error.message || 'Unable to load documents.'
    )}</td></tr>`;
  }
}

async function selectFolder(folderId) {
  state.selectedFolderId = folderId;
  state.expandedFolders.add(folderId);
  state.documents = [];

  renderFolderList();
  renderDetail();
  await loadDocuments(folderId);
}

async function showFirstFolder() {
  if (!state.folders.length) {
    renderFolderList();
    renderProgress();
    return;
  }

  // back after leaving a run mid-way: open its folder, where the notice shows
  const left = state.leftRun && findFolder(state.leftRun.folderId);
  if (left) await revealFolder(left);
  else await selectFolder(state.folders[0].id);
}

/* --------------------------------------------------------------------------
   Scan polling
   -------------------------------------------------------------------------- */
async function handleScanStatus(status) {
  if (status.error) {
    console.error('Scan status polling failed.', status.error);
    return;
  }

  const previous = new Map((state.scan.folders || []).map((folder) => [folder.id, folder.complete]));
  const wasScanning = state.scan.scanning;
  state.scan = status;
  syncFolderProgress(status);
  if (wasScanning && !status.scanning) await loadLocations();

  const folder = selectedFolder();
  if (!folder) return;

  renderSteps(folder);
  renderProgress();

  const snapshot = status.folders.find((item) => item.id === folder.id);
  if (snapshot && snapshot.complete && previous.get(folder.id) !== true) {
    await loadDocuments(folder.id);
  }
}

function startWatchingScan({ immediate = true } = {}) {
  if (state.stopScanWatch) {
    state.stopScanWatch();
    state.stopScanWatch = null;
  }

  state.stopScanWatch = services.intake.watchScan(projectId, handleScanStatus, {
    intervalMs: 1000,
    immediate,
  });
}

// start = the folder scan or one file's; both report on the selected folder
async function runScan(start) {
  const folder = selectedFolder();
  if (!folder) return;

  const button = byId('btnScan');
  button.disabled = true;

  try {
    const status = await start(folder);
    state.scan = status;
    state.leftRun = null;
    syncFolderProgress(status);
    renderSteps(folder);
    renderProgress();
    startWatchingScan({ immediate: false });
  } catch (error) {
    setText(byId('pTitle'), 'Could not start extraction');
    setText(byId('pFile'), error.message);
  } finally {
    button.disabled = state.scan.scanning;
  }
}

// Review in an iframe over this page: same tab, so same login; its Intake links call closeReviewLayer
function openReviewLayer(href) {
  const layer = document.createElement('iframe');
  layer.className = 'in-layer';
  layer.title = 'Review';
  layer.src = href;
  document.body.append(layer);
}
window.closeReviewLayer = () => qs('.in-layer')?.remove();

/* --------------------------------------------------------------------------
   Events
   -------------------------------------------------------------------------- */
function wireEvents() {
  state.tabs = initTabs();
  initUpload({ selectedPath: () => state.selectedFolderId, onUploaded: refreshAfterUpload });
  byId('btnRefreshLocations').addEventListener('click', loadLocations);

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

  byId('btnScan').addEventListener('click', () => runScan((folder) => services.intake.startFolderScan(projectId, folder.id)));

  byId('queue').addEventListener('click', (event) => {
    const button = event.target.closest('[data-extract-file]');
    if (button) runScan((folder) => services.intake.startFileScan(projectId, folder.id, button.dataset.extractFile));
  });

  byId('btnExtract').addEventListener('click', () => {
    window.location.href = 'extraction-review.html';
  });

  // The run's progress stream lives in this page. While it runs, Review opens as a layer over
  // this page instead of replacing it, and links back to Intake stay put; reload, close or
  // sign-out ask first, and leaving anyway shows the leftRun notice on return
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]');
    if (!link || link.target || !state.scan.scanning) return;
    event.preventDefault();
    if (link.getAttribute('href') === 'extraction-review.html') openReviewLayer(link.href);
  });

  window.addEventListener('beforeunload', (event) => {
    if (state.scan.scanning) {
      event.preventDefault();
      event.returnValue = ''; // older browsers show the prompt only when this is set
      return;
    }
    if (state.stopScanWatch) state.stopScanWatch();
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
  state.leftRun = services.intake.leftRun();
  loadLocations();

  try {
    const [project, summary, folders, scan] = await Promise.all([
      services.projects.getProject(projectId),
      services.intake.getSummary(projectId),
      services.folders.listByProject(projectId),
      services.intake.getScanStatus(projectId),
    ]);

    renderProject(project);
    renderSummary(summary);

    state.folders = folders;
    state.scan = scan;
    syncFolderProgress(scan);
    renderFolderList();

    await showFirstFolder();

    if (scan.scanning) startWatchingScan({ immediate: false });
  } catch (error) {
    console.error('Unable to load the document intake screen.', error);
    byId('folderList').innerHTML = `<p class="md-state md-state--error">${escapeHtml(
      error.message || 'Unable to load project folders.'
    )}</p>`;
    byId('btnExtract').disabled = true;
  }
}

init();
