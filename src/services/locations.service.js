import { bundle, load } from './demo-api';

// location row, e.g. {"id": "1ST-001", "parent": "1ST", "description": "STAIR (1)", "location_code": "CUCGNBFFS001", ...}
// a bundle without a locations dataset has none yet
export async function list(project = bundle) {
  return project.datasets.includes('locations') ? (await load('locations', project)).rows : [];
}
