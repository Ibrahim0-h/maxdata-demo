import { config } from '../config';
import { endpoints } from './endpoints';
import { http } from './http';
import { mockApi } from './mocks';
import { fileType, filesIn } from './documents.service';

/**
 * Folders belonging to a project, including scan counts/progress.
 */
function folderTree(entries, parent = '') {
  return entries
    .filter((entry) => entry.type === 'directory')
    .map((entry) => {
      const id = parent ? `${parent}/${entry.name}` : entry.name;
      return {
        id,
        name: entry.name,
        color: '#3aa0ff',
        icon: 'folder',
        fileCount: entry.files_count,
        classifiedCount: 0,
        extractionReadyCount: 0,
        types: [...new Set(filesIn(entry).map((file) => fileType(file.name).toUpperCase()))],
        scanProgress: 100,
        currentFile: null,
        children: folderTree(entry.children, id),
      };
    });
}

export function countFolders(folders) {
  return folders.reduce((sum, folder) => sum + (folder.id === '' ? 0 : 1) + countFolders(folder.children || []), 0);
}

export async function listByProject(projectId = config.defaultProjectId) {
  if (config.useMocks) return mockApi.folders.listByProject(projectId);

  // Folder IDs keep the full path under the upload root, e.g. "sv42/Fire/Level 1".
  const { files } = await http.get(endpoints.listFiles());
  const folders = folderTree(files);
  const rootFiles = files.filter((entry) => entry.type === 'file');
  if (rootFiles.length) return [{
    id: '', name: 'Upload root', color: '#3aa0ff', icon: 'folder',
    fileCount: rootFiles.length + folders.reduce((sum, folder) => sum + folder.fileCount, 0),
    classifiedCount: 0, extractionReadyCount: 0,
    types: [...new Set([...rootFiles.map((file) => fileType(file.name).toUpperCase()), ...folders.flatMap((folder) => folder.types)])],
    scanProgress: 100, currentFile: null, children: folders,
  }];
  return folders;
}

/**
 * Create an empty intake folder.
 */
export async function create(projectId, { name }) {
  if (config.useMocks) return mockApi.folders.create(projectId, { name });
  throw new Error('Creating a folder is not in the backend yet: upload one at /api/upload_folder_page.');
}

export default { listByProject, create };
