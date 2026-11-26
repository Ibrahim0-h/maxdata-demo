import { config } from '../config';
import { endpoints } from './endpoints';
import { countFolders, listByProject } from './folders.service';
import { mockApi } from './mocks';
import { consumeEvents } from './sse';

/**
 * Aggregated intake counters (folders, files, exceptions, ETA).
 */
export async function getSummary(projectId = config.defaultProjectId) {
  if (config.useMocks) return mockApi.intake.getSummary(projectId);

  // counted from GET /list_files; backend has no classification, so those counters stay 0
  const folders = await listByProject(projectId);
  return {
    folderCount: countFolders(folders),
    totalFiles: folders.reduce((sum, folder) => sum + folder.fileCount, 0),
    classifiedFiles: 0,
    extractionReadyFiles: 0,
    exceptions: 0,
    estimatedMinutes: 0,
  };
}

// Scan = POST /process_folder?path=<folder>, answered with a stream of server-sent events, e.g.
//   event: progress
//   data: {"filename": "Fire/SV42-001.pdf", "file_progress": 0.5, "progress": 0.3}
// then one "completed" or "error" event. The page polls getScanStatus every second, so the stream only updates this.
// progress = whole folder, file_progress = the file being processed (moves per page for PDFs).
// Leaving the page drops the stream, but through the dev-server proxy the backend run goes on unseen.
const scan = { folderId: null, scanning: false, progress: 0, fileProgress: 0, currentFile: null, startedAt: 0, result: null, failure: null };

// The run this tab started, kept until its stream ends, so a page loaded after leaving mid-run can say so.
// The backend has no status endpoint: that page cannot show the run's progress or learn when it ends.
const RUN_KEY = 'maxdata.run';

function scanSnapshot() {
  const elapsedSeconds = (Date.now() - scan.startedAt) / 1000;
  return {
    scanning: scan.scanning,
    result: scan.result,
    failure: scan.failure,
    // time so far scaled by the share left, e.g. 60 s at 0.3 -> 140 s
    etaSeconds: scan.scanning && scan.progress ? Math.round((elapsedSeconds * (1 - scan.progress)) / scan.progress) : 0,
    folders: scan.folderId !== null
      ? [
          {
            id: scan.folderId,
            scanProgress: Math.round(scan.progress * 100),
            fileProgress: Math.round(scan.fileProgress * 100),
            currentFile: scan.currentFile,
            complete: Boolean(scan.result),
          },
        ]
      : [],
  };
}

// one event, e.g. 'event: progress\ndata: {"filename": "Fire/SV42-001.pdf", "progress": 0.3, ...}'
function handleScanEvent(type, data) {
  if (type === 'progress') Object.assign(scan, { progress: data.progress, fileProgress: data.file_progress, currentFile: data.filename });
  if (type === 'completed') Object.assign(scan, { progress: 1, fileProgress: 1, result: data });
  if (type === 'error') scan.failure = data.error_message;
}

async function readScanEvents(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = consumeEvents(buffer + value, handleScanEvent);
    }
    if (!scan.result && !scan.failure) scan.failure = 'Processing ended before completion was confirmed.';
  } catch (error) {
    scan.failure = error.message;
  } finally {
    scan.scanning = false;
    reader.releaseLock();
    window.sessionStorage.removeItem(RUN_KEY);
  }
}

/**
 * A run this tab started and left before its stream ended, e.g. {"folderId": "sv42", "path": "sv42/a.pdf", "startedAt": 1793103609849}.
 *
 * @returns {{folderId:string, path:string, startedAt:number}|null}
 */
export function leftRun() {
  if (config.useMocks || scan.scanning) return null;
  return JSON.parse(window.sessionStorage.getItem(RUN_KEY) || 'null');
}

/**
 * Current scan state for every folder of the project.
 *
 * @returns {Promise<{scanning:boolean, etaSeconds:number, folders:Array<{id:string,scanProgress:number,currentFile:string|null,complete:boolean}>}>}
 */
export async function getScanStatus(projectId = config.defaultProjectId) {
  if (config.useMocks) return mockApi.intake.getScanStatus(projectId);
  return scanSnapshot();
}

// /process_folder and /process_file answer the same stream; the progress shows on folderId either way
async function startScan(endpoint, path, folderId) {
  // raw fetch, not http: the stream stays open for the whole run, longer than http's timeout
  const url = `${config.apiBaseUrl}${endpoint}?path=${encodeURIComponent(path)}`;
  const response = await fetch(url, { method: 'POST' });
  // bad path = plain JSON error, e.g. {"error_message": "Directory not found: x"}
  if (!response.ok) throw new Error((await response.json()).error_message);

  Object.assign(scan, { folderId, scanning: true, progress: 0, fileProgress: 0, currentFile: null, startedAt: Date.now(), result: null, failure: null });
  window.sessionStorage.setItem(RUN_KEY, JSON.stringify({ folderId, path, startedAt: scan.startedAt }));
  readScanEvents(response.body); // not awaited: runs until the stream ends
  return scanSnapshot();
}

/**
 * Ask the backend to (re)scan one folder.
 */
export async function startFolderScan(projectId, folderId) {
  if (config.useMocks) return mockApi.intake.startFolderScan(projectId, folderId);
  return startScan(endpoints.processFolder(), folderId, folderId);
}

/**
 * Ask the backend to extract one file of a folder. Real backend only: the file buttons are not shown with mocks.
 */
export async function startFileScan(projectId, folderId, fileName) {
  // folder id '' = the upload root, so the file path is the name alone
  return startScan(endpoints.processFile(), folderId ? `${folderId}/${fileName}` : fileName, folderId);
}

/**
 * Poll the scan endpoint until the project stops scanning.
 * Returns an unsubscribe function.
 *
 * @param {string} projectId
 * @param {(status: object) => void} onStatus
 * @param {{intervalMs?: number, immediate?: boolean}} [options]
 */
export function watchScan(projectId, onStatus, { intervalMs = 1000, immediate = true } = {}) {
  let stopped = false;
  let timer = null;

  const tick = async () => {
    if (stopped) return;

    try {
      const status = await getScanStatus(projectId);
      if (stopped) return;

      onStatus(status);

      if (!status.scanning) {
        stopped = true;
        return;
      }
    } catch (error) {
      if (stopped) return;
      onStatus({ scanning: false, etaSeconds: 0, folders: [], error });
      return;
    }

    timer = window.setTimeout(tick, intervalMs);
  };

  if (immediate) tick();
  else timer = window.setTimeout(tick, intervalMs);

  return () => {
    stopped = true;
    if (timer) window.clearTimeout(timer);
  };
}

export default { getSummary, getScanStatus, startFolderScan, startFileScan, leftRun, watchScan };
