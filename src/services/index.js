/**
 * Single entry point for the pages:
 *
 *   import { services } from '../../services';
 *   const folders = await services.folders.listByProject('RMC-001');
 *
 * Every service transparently switches between the REST API and the
 * in-memory mock based on `USE_MOCKS` (see `src/config.js`).
 */
import * as projects from './projects.service';
import * as folders from './folders.service';
import * as documents from './documents.service';
import * as intake from './intake.service';
import * as assets from './assets.service';
import * as extraction from './extraction.service';
import * as uploads from './uploads.service';
import * as locations from './locations.service';

export const services = { projects, folders, documents, intake, assets, extraction, uploads, locations };

export { ApiError } from './api-error';
export { http, request, storeToken, clearStoredToken, readStoredToken } from './http';
export { endpoints } from './endpoints';
export { config } from '../config';

export default services;
