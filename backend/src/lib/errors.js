// One error type for every expected failure. The error handler in app.js turns it into
// the AGENTS.md 5.6 format: { error: { code, message, details } }.
export class AppError extends Error {
  constructor(code, status, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export const notFound = (message = 'Not found') => new AppError('NOT_FOUND', 404, message);
export const validationError = (message, details = []) =>
  new AppError('VALIDATION_ERROR', 400, message, details);

// Express 4 does not catch rejected promises from async handlers; this forwards them to next().
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
