/**
 * Single entry point for the pages:
 *
 *   import { services } from '../../services';
 *   const folders = await services.folders.listByProject();
 *
 * Every service answers from the local demo api (src/data/), see `demo-api.js`.
 */
import { bundle, bundles, selectBundle, storedBundle } from './demo-api';
import * as folders from './folders.service';
import * as documents from './documents.service';
import * as intake from './intake.service';
import * as assets from './assets.service';
import * as extraction from './extraction.service';
import * as locations from './locations.service';

export const services = {
  bundles: { get current() { return bundle; }, list: bundles, select: selectBundle, stored: storedBundle },
  folders, documents, intake, assets, extraction, locations,
};

export default services;
