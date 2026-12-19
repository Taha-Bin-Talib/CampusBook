import { AppError } from '../lib/errors.js';

// validate(schema, source) returns Express middleware that checks req[source]
// (body by default) against a Zod schema.
//  - on success, req[source] is replaced by the parsed data, so unknown fields
//    are dropped and trimmed/lowercased values are what the route sees;
//  - on failure, it passes a 400 VALIDATION_ERROR with one detail per bad field.
export function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (result.success) {
      req[source] = result.data;
      return next();
    }
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    const message = details[0] ? details[0].message : 'Invalid request';
    return next(new AppError('VALIDATION_ERROR', 400, message, details));
  };
}
