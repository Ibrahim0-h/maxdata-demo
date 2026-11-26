// Local demo api: no backend, every answer comes from src/data/ (manifest + one folder of JSON per bundle).
import manifest from '../data/manifest.json';

// storage can throw (blocked site data, private mode): then nothing is remembered
export function readStored(storage, key) {
  try {
    return JSON.parse(window[storage].getItem(key));
  } catch {
    return null;
  }
}

export function writeStored(storage, key, value) {
  try {
    window[storage].setItem(key, JSON.stringify(value));
  } catch {
    /* not remembered */
  }
}

const BUNDLE_KEY = 'maxdata.bundle';

export const bundles = manifest.bundles;

// open bundle, e.g. {"id": "EXT3", "name": "CUC Generator Building", "datasets": ["tree", "assets", ...], "counts": {...}}
// a stored id no longer in the manifest falls back to the first bundle
export const bundle = bundles.find((item) => item.id === readStored('localStorage', BUNDLE_KEY)) || bundles[0];

// the page reloads after this, so `bundle` stays fixed for a page's life
export const selectBundle = (id) => writeStored('localStorage', BUNDLE_KEY, id);

const loaded = {};

// one dataset of the open bundle, e.g. load('assets') -> {"source": "...", "columns": [...], "rows": [...]}
// each JSON file is its own lazy chunk, so only what the open bundle uses is fetched
export function load(dataset) {
  loaded[dataset] ||= import(`../data/${bundle.id}/${dataset}.json`).then((module) => module.default);
  return loaded[dataset];
}
