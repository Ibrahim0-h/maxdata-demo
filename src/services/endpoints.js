/**
 * REST paths used by the frontend.
 * Keeping them in one module makes the API contract easy to audit.
 */
export const endpoints = {
  // Projects
  project: (projectId) => `/projects/${encodeURIComponent(projectId)}`,

  // Intake
  projectFolders: (projectId) => `/projects/${encodeURIComponent(projectId)}/folders`,
  folder: (folderId) => `/folders/${encodeURIComponent(folderId)}`,
  folderScan: (folderId) => `/folders/${encodeURIComponent(folderId)}/scan`,
  folderDocuments: (folderId) => `/folders/${encodeURIComponent(folderId)}/documents`,
  projectScanStatus: (projectId) => `/projects/${encodeURIComponent(projectId)}/scan`,
  projectIntakeSummary: (projectId) => `/projects/${encodeURIComponent(projectId)}/intake-summary`,

  // Extraction review
  projectReviewSummary: (projectId) => `/projects/${encodeURIComponent(projectId)}/review-summary`,
  projectAssets: (projectId) => `/projects/${encodeURIComponent(projectId)}/assets`,
  asset: (assetId) => `/assets/${encodeURIComponent(assetId)}`,
  assetFields: (assetId) => `/assets/${encodeURIComponent(assetId)}/fields`,
  assetApprove: (assetId) => `/assets/${encodeURIComponent(assetId)}/approve`,
  assetDuplicate: (assetId) => `/assets/${encodeURIComponent(assetId)}/duplicate`,
  projectImport: (projectId) => `/projects/${encodeURIComponent(projectId)}/import`,
  projectReviewReport: (projectId) => `/projects/${encodeURIComponent(projectId)}/review-report`,

  // Source documents
  assetSourceDocument: (assetId) => `/assets/${encodeURIComponent(assetId)}/source-document`,

  // FastAPI demo backend (demo/src/endpoints/dashboard.py); the paths above are the contract it does not serve yet
  assets: () => '/assets',
  listFiles: () => '/list_files',
  processFolder: () => '/process_folder',
  processFile: () => '/process_file',
  uploadFile: () => '/upload_file',
  uploadFolder: () => '/upload_folder',
  uploadLimits: () => '/upload_limits',
  locations: () => '/locations',
};

export default endpoints;
