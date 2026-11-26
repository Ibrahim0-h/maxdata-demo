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

export const storedBundle = () => bundles.find((item) => item.id === readStored('localStorage', BUNDLE_KEY));
export let bundle = storedBundle() || bundles[0];

export function selectBundle(project) {
  bundle = project;
  writeStored('localStorage', BUNDLE_KEY, project.id);
}

const loaded = {};

// One lazy chunk per bundle and dataset.
export function load(dataset, project = bundle) {
  const key = `${project.id}/${dataset}`;
  loaded[key] ||= import(`../data/${key}.json`).then((module) => module.default);
  return loaded[key];
}
