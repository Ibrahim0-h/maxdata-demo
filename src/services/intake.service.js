import { bundle, load, readStored, writeStored } from './demo-api';
import { countFolders, filesIn, findNode, listByProject } from './folders.service';

/**
 * Aggregated intake counters (folders, files).
 */
export async function getSummary() {
  const folders = await listByProject();
  return { folderCount: countFolders(folders), totalFiles: folders[0].fileCount };
}

// Run = a fake extraction of a folder or of one file: its files go Queued -> Processing -> Extracted one by one.
// Everything follows from the start time, so the run goes on while Review is open and across reloads.
// Kept per bundle, e.g. {"folderId": "02_Equipment", "path": "02_Equipment/AR/x.pdf", "startedAt": 1793103609849}
// folderId = folder the progress shows on; path = what is processed, the folder itself or one file in it.
const RUN_KEY = `maxdata.run.${bundle.id}`;

// per file: 2 s alone, and a folder of any size takes 30 s, e.g. 900 files -> 33 ms each
const stepMs = (count) => Math.min(2000, 30000 / count);

/**
 * Where the stored run is now: its files in order and the index of the one being processed (= files done).
 *
 * @returns {Promise<{run:object, files:Array<object>, step:number, elapsed:number, index:number}|null>}
 */
export async function runProgress() {
  const run = readStored('sessionStorage', RUN_KEY);
  if (!run) return null;
  const node = findNode(await load('tree'), run.path);
  const files = node.type === 'directory' ? filesIn(node) : [node];
  const step = stepMs(files.length);
  const elapsed = Date.now() - run.startedAt;
  return { run, files, step, elapsed, index: Math.min(files.length, Math.floor(elapsed / step)) };
}

// rows of a dataset the run extracted: the whole bundle = every row, else rows citing one of its files
async function extracted(dataset, run, files) {
  if (!bundle.datasets.includes(dataset)) return 0;
  const { rows } = await load(dataset);
  if (run.path === '') return rows.length;
  const paths = new Set(files.map((file) => file.path));
  return rows.filter((row) => paths.has(row.source_path)).length;
}

/**
 * Current scan state: at most one folder, the run's.
 *
 * @returns {Promise<{scanning:boolean, etaSeconds:number, result:object|null, folders:Array<{id:string,scanProgress:number,fileProgress:number,currentFile:string|null,complete:boolean}>}>}
 */
export async function getScanStatus() {
  const progress = await runProgress();
  if (!progress) return { scanning: false, etaSeconds: 0, result: null, folders: [] };

  const { run, files, step, elapsed, index } = progress;
  const scanning = index < files.length;
  const total = files.length * step;
  return {
    scanning,
    etaSeconds: scanning ? Math.ceil((total - elapsed) / 1000) : 0,
    result: scanning
      ? null
      : {
          files_total: files.length,
          assets_extracted: await extracted('assets', run, files),
          locations_extracted: await extracted('locations', run, files),
        },
    folders: [
      {
        id: run.folderId,
        scanProgress: scanning ? Math.floor((elapsed / total) * 100) : 100,
        fileProgress: Math.floor(((elapsed % step) / step) * 100),
        currentFile: scanning ? files[index].path : null,
        complete: !scanning,
      },
    ],
  };
}

function startScan(folderId, path) {
  writeStored('sessionStorage', RUN_KEY, { folderId, path, startedAt: Date.now() });
  return getScanStatus();
}

/**
 * (Re)scan one folder.
 */
export function startFolderScan(folderId) {
  return startScan(folderId, folderId);
}

/**
 * Extract one file of a folder; folder id "" = the bundle root, so the file path is the name alone.
 */
export function startFileScan(folderId, fileName) {
  return startScan(folderId, folderId ? `${folderId}/${fileName}` : fileName);
}

/**
 * Poll the scan state until the run ends. Returns an unsubscribe function.
 *
 * @param {(status: object) => void} onStatus
 * @param {{intervalMs?: number}} [options]
 */
export function watchScan(onStatus, { intervalMs = 250 } = {}) {
  let stopped = false;
  let timer = null;

  const tick = async () => {
    const status = await getScanStatus();
    if (stopped) return;
    onStatus(status);
    if (status.scanning) timer = window.setTimeout(tick, intervalMs);
  };

  timer = window.setTimeout(tick, intervalMs);

  return () => {
    stopped = true;
    window.clearTimeout(timer);
  };
}

export default { getSummary, getScanStatus, runProgress, startFolderScan, startFileScan, watchScan };
