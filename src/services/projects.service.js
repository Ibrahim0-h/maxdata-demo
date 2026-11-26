import { config } from '../config';
import { mockApi } from './mocks';

/**
 * @returns {Promise<{id:string,name:string,sector:string,deliveryType:string,phase:string,startDate:string,goLiveDate:string}>}
 */
export async function getProject(projectId = config.defaultProjectId) {
  if (config.useMocks) return mockApi.projects.get(projectId);
  // backend has no projects: one fixed project
  return {
    id: projectId,
    name: 'Haram Expansion Project',
    sector: '–',
    deliveryType: '–',
    phase: '–',
    startDate: '–',
    goLiveDate: '–',
  };
}

export default { getProject };
