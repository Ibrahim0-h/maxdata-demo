import { config } from '../config';
import { ApiError } from './api-error';

/* --------------------------------------------------------------------------
   Auth token helpers
   -------------------------------------------------------------------------- */
export function readStoredToken() {
  try {
    return window.localStorage.getItem(config.tokenStorageKey);
  } catch (error) {
    return null;
  }
}

export function storeToken(token) {
  try {
    if (token) window.localStorage.setItem(config.tokenStorageKey, token);
    else window.localStorage.removeItem(config.tokenStorageKey);
  } catch (error) {
    /* storage can be unavailable in private browsing - requests still work without a token */
  }
}

export function clearStoredToken() {
  storeToken(null);
}

/* --------------------------------------------------------------------------
   Request helpers
   -------------------------------------------------------------------------- */
function buildUrl(path, query) {
  const url = new URL(`${config.apiBaseUrl}${path}`, window.location.origin);

  Object.entries(query || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    url.searchParams.set(key, String(value));
  });

  return url.toString();
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    return text;
  }
}

/**
 * Fetch wrapper used by every service.
 *
 * @param {string} path - path from `endpoints.js`
 * @param {object} [options]
 * @param {string} [options.method]
 * @param {object} [options.query]
 * @param {object|FormData} [options.body]
 * @param {object} [options.headers]
 * @param {'json'|'text'|'blob'} [options.responseType]
 * @param {AbortSignal} [options.signal]
 */
export async function request(path, options = {}) {
  const { method = 'GET', query, body, headers = {}, responseType = 'json', signal } = options;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), config.requestTimeoutMs);

  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const token = readStoredToken();
  const url = buildUrl(path, query);

  const requestHeaders = {
    Accept: responseType === 'blob' ? '*/*' : 'application/json',
    ...(body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
      signal: controller.signal,
      credentials: 'same-origin',
    });
  } catch (error) {
    window.clearTimeout(timeoutId);

    if (error && error.name === 'AbortError') {
      throw new ApiError('The request timed out.', { code: 'timeout', url });
    }

    throw new ApiError('The server could not be reached.', { code: 'network_error', details: error, url });
  }

  window.clearTimeout(timeoutId);

  if (!response.ok) {
    const raw = await response.text().catch(() => '');
    const payload = raw ? parseJson(raw) : null;
    const message =
      (payload && (payload.error_message || payload.message || payload.error || payload.detail)) ||
      `Request failed with status ${response.status}.`;

    throw new ApiError(message, {
      status: response.status,
      code: (payload && payload.code) || 'http_error',
      details: payload,
      url,
    });
  }

  if (response.status === 204) return null;
  if (responseType === 'blob') return response.blob();

  const text = await response.text();
  if (!text) return null;

  return responseType === 'text' ? text : parseJson(text);
}

export const http = {
  get: (path, options) => request(path, { ...options, method: 'GET' }),
  post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
  put: (path, body, options) => request(path, { ...options, method: 'PUT', body }),
  patch: (path, body, options) => request(path, { ...options, method: 'PATCH', body }),
  del: (path, options) => request(path, { ...options, method: 'DELETE' }),
};

export default http;
