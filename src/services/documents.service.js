import { load } from './demo-api';
import { fileType, findNode } from './folders.service';
import { runProgress } from './intake.service';

/**
 * Files directly inside an intake folder, with where the run is on each.
 */
export async function listByFolder(folderId) {
  const [tree, progress] = await Promise.all([load('tree'), runProgress()]);
  // run file path -> its turn, e.g. "02_Equipment/AR/a.pdf" -> 0
  const turn = new Map((progress?.files || []).map((file, index) => [file.path, index]));
  const status = (path) => {
    if (!turn.has(path)) return 'Uploaded';
    if (turn.get(path) < progress.index) return 'Extracted';
    return turn.get(path) === progress.index ? 'Processing' : 'Queued';
  };

  // tree lists names only: no size, date or classification
  return findNode(tree, folderId).children.filter((entry) => entry.type === 'file').map((file) => ({
    name: file.name,
    type: fileType(file.name),
    size: '–',
    status: status(file.path),
    classification: '–',
    updatedAt: '–',
  }));
}

export default { listByFolder };
