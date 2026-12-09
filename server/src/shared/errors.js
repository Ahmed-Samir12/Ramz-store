// Errors that services can throw. The error handler turns them into JSON responses.
// `expose: true` means the message and details are safe to send to the browser.
export class AppError extends Error {
  constructor(
    message,
    { status = 500, code = 'INTERNAL_ERROR', expose = false, cause, details } = {},
  ) {
    super(message, { cause });
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.expose = expose;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(issues) {
    super('Request validation failed', {
      status: 400,
      code: 'VALIDATION_ERROR',
      expose: true,
      details: issues,
    });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required', code = 'UNAUTHORIZED') {
    super(message, { status: 401, code, expose: true });
  }
}

// Used by staff login for EVERY failure (unknown account, wrong password, deactivated account).
// One class, one status, one code: the client can never tell the cases apart.
export class InvalidCredentialsError extends AppError {
  constructor() {
    super('Invalid credentials', { status: 401, code: 'INVALID_CREDENTIALS', expose: true });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden', code = 'FORBIDDEN') {
    super(message, { status: 403, code, expose: true });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found') {
    super(message, { status: 404, code: 'NOT_FOUND', expose: true });
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict', code = 'CONFLICT') {
    super(message, { status: 409, code, expose: true });
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Too many requests') {
    super(message, { status: 429, code: 'TOO_MANY_REQUESTS', expose: true });
  }
}

// The server is too busy to do this now (review S2: too many password checks at once). Retry-After tells the client
// when to try again. Nothing was checked, so it says nothing about the account or the password.
export class ServerBusyError extends AppError {
  constructor(retryAfterSeconds = 5) {
    super('Server busy', { status: 503, code: 'SERVER_BUSY', expose: true });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
