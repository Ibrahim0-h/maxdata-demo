import { load } from './demo-api';

// tree node from src/data/<bundle>/tree.json, e.g.
// {"name": "AR", "type": "directory", "path": "02_Equipment/AR", "files_count": 31, "children": [...]}; root path = ""

// file nodes under a directory at any depth, in tree order
export const filesIn = (node) => node.children.flatMap((child) => (child.type === 'directory' ? filesIn(child) : [child]));

// "Fire/SV42-001.PDF" -> "pdf"
export const fileType = (name) => name.split('.').pop().toLowerCase();

// node at a tree path, e.g. "02_Equipment/AR"
export const findNode = (root, path) =>
  (path ? path.split('/') : []).reduce((node, name) => node.children.find((child) => child.name === name), root);

// folder id = its tree path, so the bundle root is the one folder with id ""
function folder(node) {
  return {
    id: node.path,
    name: node.name,
    color: '#3aa0ff',
    fileCount: node.files_count,
    types: [...new Set(filesIn(node).map((file) => fileType(file.name).toUpperCase()))],
    children: node.children.filter((child) => child.type === 'directory').map(folder),
  };
}

export function countFolders(folders) {
  return folders.reduce((sum, item) => sum + (item.id === '' ? 0 : 1) + countFolders(item.children), 0);
}

export async function listByProject() {
  return [folder(await load('tree'))];
}

export default { listByProject, countFolders };
