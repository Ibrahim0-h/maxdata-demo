import { assets as assetSeed, folders as folderSeed, intakeSummary, project, reviewSummary } from './data';

/* --------------------------------------------------------------------------
   In-memory API used while USE_MOCKS=true.
   Every method mirrors the corresponding REST endpoint in `services/`.
   -------------------------------------------------------------------------- */
const LATENCY_MS = 120;
const SCAN_SECONDS = 10;

const wait = (ms = LATENCY_MS) => new Promise((resolve) => window.setTimeout(resolve, ms));
const clone = (value) => JSON.parse(JSON.stringify(value));

const state = {
  folders: clone(folderSeed),
  assets: clone(assetSeed),
  scan: {
    active: true,
    etaSeconds: 12,
  },
};

function findFolder(folderId) {
  const folder = state.folders.find((item) => item.id === folderId);
  if (!folder) throw new Error(`Folder ${folderId} was not found.`);
  return folder;
}

function findAsset(assetId) {
  const asset = state.assets.find((item) => item.id === assetId);
  if (!asset) throw new Error(`Asset ${assetId} was not found.`);
  return asset;
}

function toFolderDto(folder) {
  return {
    id: folder.id,
    name: folder.name,
    color: folder.color,
    icon: folder.icon,
    fileCount: folder.fileCount,
    classifiedCount: folder.classifiedCount,
    extractionReadyCount: folder.extractionReadyCount,
    types: [...folder.types],
    scanProgress: Math.round(folder.scanProgress),
    currentFile: folder.currentFile,
    documentCount: folder.documents.length,
  };
}

/* --------------------------------------------------------------------------
   Simulated scan engine
   -------------------------------------------------------------------------- */
function advanceScan() {
  const running = state.folders.filter((folder) => folder.scanProgress < 100);

  if (!running.length) {
    state.scan.active = false;
    state.scan.etaSeconds = 0;
    return;
  }

  running.forEach((folder) => {
    const before = folder.scanProgress;
    folder.scanProgress = Math.min(100, folder.scanProgress + (folder.scanStep || 0));

    if (before < 100 && folder.scanProgress >= 100) {
      folder.documents.forEach((document) => {
        if (document.status === 'Processing') document.status = 'Classified';
        else if (document.status === 'Queued') document.status = 'Scanned';
      });
    }
  });

  state.scan.etaSeconds = Math.max(0, state.scan.etaSeconds - 1);
  state.scan.active = state.folders.some((folder) => folder.scanProgress < 100);
}

function scanSnapshot() {
  return {
    scanning: state.scan.active,
    etaSeconds: state.scan.etaSeconds,
    folders: state.folders.map((folder) => ({
      id: folder.id,
      scanProgress: Math.round(folder.scanProgress),
      currentFile: folder.currentFile,
      complete: folder.scanProgress >= 100,
    })),
  };
}

/* --------------------------------------------------------------------------
   Extracted values
   -------------------------------------------------------------------------- */
const EXTRACTED_FIELDS = [
  { field: 'Asset Tag', key: 'tag', confidence: 98 },
  { field: 'Description', key: 'description', confidence: 95 },
  { field: 'Location', key: 'location', confidence: 87 },
  { field: 'Asset Type', key: 'assetType', confidence: 96 },
  { field: 'Manufacturer', key: 'manufacturer', confidence: 93 },
  { field: 'Model', key: 'model', confidence: 92 },
  { field: 'Serial No.', key: 'serialNumber', confidence: 91 },
  { field: 'Warranty Expiry', key: 'warrantyExpiry', confidence: 88 },
];

function toExtractedValues(asset) {
  return EXTRACTED_FIELDS.map(({ field, key, confidence }) => ({
    field,
    key,
    value: asset[key] ?? null,
    confidence: asset[key] ? confidence : null,
    suggestedValue: asset[key] ?? null,
    suggestions: asset[key] ? [] : ['12 months from handover', '24 months from handover', '36 months from handover'],
  }));
}

/* --------------------------------------------------------------------------
   CSV report
   -------------------------------------------------------------------------- */
function toCsv(rows) {
  const escape = (value) => {
    if (value === null || value === undefined) return '';
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  const header = [
    'Asset Tag',
    'Description',
    'Location',
    'Asset Type',
    'Manufacturer',
    'Model',
    'Serial No.',
    'Warranty Expiry',
    'Source Document',
    'Validation Status',
  ];

  return [
    header.join(','),
    ...rows.map((row) =>
      [
        row.tag,
        row.description,
        row.location,
        row.assetType,
        row.manufacturer,
        row.model,
        row.serialNumber,
        row.warrantyExpiry,
        row.sourceDocument,
        row.validationStatus,
      ]
        .map(escape)
        .join(',')
    ),
  ].join('\n');
}

/* --------------------------------------------------------------------------
   Public mock API
   -------------------------------------------------------------------------- */
export const mockApi = {
  projects: {
    async get(projectId) {
      await wait();
      return { ...clone(project), id: projectId };
    },
  },

  folders: {
    async listByProject(projectId) {
      await wait();
      return state.folders.map(toFolderDto);
    },

    async create(projectId, { name }) {
      await wait(180);
      const slug = String(name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

      const folder = {
        id: `fld-${slug || 'folder'}-${Date.now()}`,
        name,
        color: '#3aa0ff',
        icon: 'folder',
        fileCount: 0,
        classifiedCount: 0,
        extractionReadyCount: 0,
        types: [],
        scanProgress: 100,
        scanStep: 0,
        currentFile: null,
        documents: [],
      };

      state.folders.push(folder);
      return toFolderDto(folder);
    },
  },

  documents: {
    async listByFolder(folderId) {
      await wait();
      return clone(findFolder(folderId).documents);
    },
  },

  intake: {
    async getSummary(projectId) {
      await wait();
      return { ...clone(intakeSummary), projectId };
    },

    async getScanStatus(projectId) {
      await wait(60);
      advanceScan();
      return scanSnapshot();
    },

    async startFolderScan(projectId, folderId) {
      await wait(200);
      const folder = findFolder(folderId);

      folder.scanProgress = 0;
      folder.scanStep = 100 / SCAN_SECONDS;
      folder.currentFile = folder.documents[0] ? folder.documents[0].name : null;

      state.scan.active = true;
      state.scan.etaSeconds = SCAN_SECONDS;

      return scanSnapshot();
    },
  },

  assets: {
    async list(projectId, { status = 'all', search = '' } = {}) {
      await wait();

      const term = search.trim().toLowerCase();
      const matchesStatus = (asset) =>
        status === 'all' ||
        asset.validationStatus === status ||
        (status === 'review' && asset.validationStatus === 'missing');

      const matchesSearch = (asset) =>
        !term ||
        [
          asset.tag,
          asset.description,
          asset.location,
          asset.assetType,
          asset.manufacturer,
          asset.model,
          asset.serialNumber,
          asset.sourceDocument,
        ]
          .join(' ')
          .toLowerCase()
          .includes(term);

      const items = state.assets.filter((asset) => matchesStatus(asset) && matchesSearch(asset));
      return { items: clone(items), total: items.length };
    },

    async get(assetId) {
      await wait();
      return clone(findAsset(assetId));
    },

    async updateField(assetId, field, value) {
      await wait(180);
      const asset = findAsset(assetId);
      asset[field] = value;
      return clone(asset);
    },

    async approve(assetId) {
      await wait(200);
      const asset = findAsset(assetId);
      asset.validationStatus = 'valid';
      return clone(asset);
    },

    async markDuplicate(assetId) {
      await wait(200);
      const asset = findAsset(assetId);
      asset.validationStatus = 'duplicate';
      return clone(asset);
    },

    async importToMaximo(projectId, assetIds) {
      await wait(600);
      return {
        projectId,
        target: 'IBM Maximo',
        imported: assetIds.length,
        completedAt: new Date().toISOString(),
      };
    },

    async exportReviewReport(projectId, { status = 'all', search = '' } = {}) {
      await wait(250);
      const term = search.trim().toLowerCase();
      const rows = state.assets.filter((asset) => {
        const matchesStatus =
          status === 'all' ||
          asset.validationStatus === status ||
          (status === 'review' && asset.validationStatus === 'missing');
        const matchesSearch =
          !term ||
          [asset.tag, asset.description, asset.sourceDocument].join(' ').toLowerCase().includes(term);
        return matchesStatus && matchesSearch;
      });

      return {
        fileName: `MaxData_Review_${projectId}.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: `\ufeff${toCsv(rows)}`,
      };
    },
  },

  extraction: {
    async getReviewSummary(projectId) {
      await wait();
      return { ...clone(reviewSummary), projectId };
    },

    async getExtractedValues(assetId) {
      await wait(90);
      return toExtractedValues(findAsset(assetId));
    },

    async getSourceDocument(assetId) {
      await wait(90);
      const asset = findAsset(assetId);
      return {
        assetId,
        fileName: asset.sourceDocument,
        pageCount: asset.sourcePages || 1,
        page: 1,
      };
    },
  },
};

export default mockApi;
