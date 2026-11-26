import { config } from '../config';
import { endpoints } from './endpoints';
import { http } from './http';
import { mockApi } from './mocks';

// backend asset, e.g. {"name": "Fire Alarm Control Panel", "code": "FACP-01", "system": "Fire Protection",
//   "subsystem": "Fire Alarm", "source_file": "TC.pdf", "page_no": 3}; any of the first four can be ""
// id = file|page|code|name, the key the backend upserts on; a code alone can repeat across pages
const toAsset = (asset) => ({
  id: [asset.source_file, asset.page_no, asset.code, asset.name].join('|'),
  tag: asset.code,
  description: asset.name,
  system: asset.system,
  subsystem: asset.subsystem,
  sourceFile: asset.source_file,
  page: asset.page_no,
  validationStatus: 'valid', // backend keeps no review state: every extracted asset shows as valid (green)
});

/**
 * Assets extracted for a project.
 *
 * @param {string} projectId
 * @param {{status?: string, search?: string, page?: number, pageSize?: number}} [filters]
 * @returns {Promise<{items: Array<object>, total: number}>}
 */
export async function list(projectId, { status = 'all', search = '' } = {}) {
  if (config.useMocks) return mockApi.assets.list(projectId, { status, search });

  // backend has no filters: GET /assets returns every asset, filtered here
  const { assets } = await http.get(endpoints.assets());
  const term = search.trim().toLowerCase();
  const items = assets
    .map(toAsset)
    .filter((asset) => status === 'all' || asset.validationStatus === status)
    .filter((asset) => !term || `${asset.tag} ${asset.description} ${asset.system} ${asset.subsystem} ${asset.sourceFile}`.toLowerCase().includes(term));
  return { items, total: items.length };
}

export async function get(assetId) {
  if (config.useMocks) return mockApi.assets.get(assetId);
  const { items } = await list();
  return items.find((asset) => asset.id === assetId);
}

/**
 * Persist a single corrected field (e.g. `warrantyExpiry`).
 */
export async function updateField(assetId, field, value) {
  if (config.useMocks) return mockApi.assets.updateField(assetId, field, value);
  throw new Error('Editing a field is not in the backend yet.');
}

export async function approve(assetId) {
  if (config.useMocks) return mockApi.assets.approve(assetId);
  throw new Error('Approving is not in the backend yet.');
}

export async function markDuplicate(assetId) {
  if (config.useMocks) return mockApi.assets.markDuplicate(assetId);
  throw new Error('Marking a duplicate is not in the backend yet.');
}

/**
 * Push approved assets to IBM Maximo.
 */
export async function importToMaximo(projectId, assetIds) {
  if (config.useMocks) return mockApi.assets.importToMaximo(projectId, assetIds);
  throw new Error('Import to Maximo is not in the backend yet.');
}

/**
 * Review report download descriptor: { fileName, mimeType, content }.
 */
export async function exportReviewReport(projectId, filters = {}) {
  if (config.useMocks) return mockApi.assets.exportReviewReport(projectId, filters);

  // CSV built here from the same list the table shows
  const { items } = await list(projectId, filters);
  const rows = [
    ['Asset Tag', 'Name', 'System', 'Subsystem', 'Source File', 'Page'],
    ...items.map((asset) => [asset.tag, asset.description, asset.system, asset.subsystem, asset.sourceFile, asset.page]),
  ];
  const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

  return {
    fileName: `MaxData_Review_${projectId}.csv`,
    mimeType: 'text/csv;charset=utf-8',
    content: `﻿${csv}`,
  };
}

export default {
  list,
  get,
  updateField,
  approve,
  markDuplicate,
  importToMaximo,
  exportReviewReport,
};
