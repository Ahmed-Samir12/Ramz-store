// The error thrown for every failed API call.
// `message` is Arabic and safe to show to the user. `code` is for the code to read (for example VALIDATION_ERROR).
export class ApiError extends Error {
  constructor({ status, code, message, requestId, details, cause }) {
    super(message, { cause });
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}
