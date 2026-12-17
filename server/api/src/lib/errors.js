export class HttpError extends Error {
  /**
   * `code` (optional) lets the app tell this error from others without reading the text, for
   * example STORAGE_FULL. `details` (optional) are extra fields sent with it.
   */
  constructor(status, message, { code, details } = {}) {
    super(message);
    this.status = status;
    if (code) this.code = code;
    if (details) this.details = details;
  }
}

export const badRequest = (msg) => new HttpError(400, msg);
export const notFound = (msg = 'Not found') => new HttpError(404, msg);
