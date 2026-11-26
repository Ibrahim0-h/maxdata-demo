import { config } from '../config';
import { endpoints } from './endpoints';
import { http } from './http';
import { mockApi } from './mocks';
import { upload as uploadFiles } from './uploads.service';

// backend entry from GET /list_files, e.g. {"name": "sv42", "type": "directory", "files_count": 943, "children": [...]}
// files under a directory at any depth, named by their path inside it, e.g. "Fire/SV42-001.pdf"
export function filesIn(directory, prefix = '') {
  return directory.children.flatMap((entry) =>
    entry.type === 'directory' ? filesIn(entry, `${prefix}${entry.name}/`) : [{ ...entry, name: `${prefix}${entry.name}` }]
  );
}

// "Fire/SV42-001.PDF" -> "pdf"
export const fileType = (name) => name.split('.').pop().toLowerCase();

/**
 * Documents inside an intake folder.
 */
export async function listByFolder(folderId) {
  if (config.useMocks) return mockApi.documents.listByFolder(folderId);

  // folder id = its path under the backend's upload root
  const { files } = await http.get(endpoints.listFiles(), { query: { path: folderId } });
  // backend lists names only: no size, date or classification
  return files.filter((entry) => entry.type === 'file').map((file) => ({
    name: file.name,
    type: fileType(file.name),
    size: '–',
    status: 'Uploaded',
    classification: '–',
    updatedAt: '–',
  }));
}

/**
 * Upload one or more files into a folder (multipart/form-data).
 */
export async function upload(folderId, files, onProgress = () => {}) {
  if (config.useMocks) {
    return { folderId, uploaded: Array.from(files).length };
  }

  const results = [];
  for (const file of files) results.push(await uploadFiles([file], { folder: false, path: folderId, onProgress }));
  return results;
}

export default { listByFolder, upload };
