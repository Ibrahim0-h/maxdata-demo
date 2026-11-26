/**
 * Error thrown for every failed REST call.
 */
export class ApiError extends Error {
  constructor(message, { status = 0, code = 'request_failed', details = null, url = '' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.url = url;
  }
}

export default ApiError;
