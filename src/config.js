/**
 * Runtime configuration.
 * Values are injected at build time by webpack's DefinePlugin (see webpack.config.js),
 * so this file contains no secrets and can be committed.
 */
const valueOrDefault = (value, fallback) => (value === undefined || value === '' ? fallback : value);

export const config = Object.freeze({
  /** REST API root, e.g. `/api` or `https://maxdata.example.com/api`. */
  apiBaseUrl: String(valueOrDefault(process.env.API_BASE_URL, '/api')).replace(/\/+$/, ''),

  /** When true the services talk to the in-memory mock API instead of HTTP. */
  useMocks: String(valueOrDefault(process.env.USE_MOCKS, 'true')).toLowerCase() !== 'false',

  /** Abort requests that take longer than this. */
  requestTimeoutMs: Number(valueOrDefault(process.env.API_TIMEOUT_MS, '15000')),

  /** localStorage key holding the bearer token. */
  tokenStorageKey: String(valueOrDefault(process.env.API_TOKEN_STORAGE_KEY, 'maxdata.api.token')),

  /** Project shown by the two screens until project routing is added. */
  defaultProjectId: 'HARAM',
});

export default config;
