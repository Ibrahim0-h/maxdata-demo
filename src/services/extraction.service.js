import { config } from '../config';
import { list as listAssets, get as getAsset } from './assets.service';
import { mockApi } from './mocks';

/**
 * Status counters for the extraction review header.
 */
export async function getReviewSummary(projectId = config.defaultProjectId) {
  if (config.useMocks) return mockApi.extraction.getReviewSummary(projectId);

  // counted from GET /assets; every asset shows as valid. Documents stay unknown: a file that gave no assets leaves no record
  const { total } = await listAssets(projectId);
  return {
    documentsProcessed: null,
    assetsExtracted: total,
    readyForImport: total,
    needsReview: 0,
    exceptions: 0,
    duplicates: 0,
  };
}

/**
 * Field-level extraction results for one asset.
 *
 * @returns {Promise<Array<{field:string,key:string,value:string|null,confidence:number|null,suggestedValue:string|null,suggestions:string[]}>>}
 */
export async function getExtractedValues(assetId) {
  if (config.useMocks) return mockApi.extraction.getExtractedValues(assetId);

  // the four fields the backend extracts, then where it read them; confidence null = shown as "—"
  const asset = await getAsset(assetId);
  return [
    { field: 'Asset Tag', key: 'tag', value: asset.tag },
    { field: 'Name', key: 'description', value: asset.description },
    { field: 'System', key: 'system', value: asset.system },
    { field: 'Subsystem', key: 'subsystem', value: asset.subsystem },
    { field: 'Source File', key: 'sourceFile', value: asset.sourceFile },
    { field: 'Page', key: 'page', value: String(asset.page) },
  ].map((field) => ({ ...field, confidence: null, suggestedValue: null, suggestions: [] }));
}

/**
 * Source document metadata used by the preview panel.
 */
export async function getSourceDocument(assetId) {
  if (config.useMocks) return mockApi.extraction.getSourceDocument(assetId);
  // file and page are recorded, but no endpoint serves the file, so there is no preview; page count unknown
  const asset = await getAsset(assetId);
  return { assetId, fileName: asset.sourceFile, page: asset.page, pageCount: null };
}

export default { getReviewSummary, getExtractedValues, getSourceDocument };
