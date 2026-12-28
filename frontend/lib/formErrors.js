// Owner: M3 (task 3.2). Turns an ApiError from lib/api.js into messages for a form:
//   { fields: { email: 'Email must end in @umt.edu.pk' }, message: 'text for the top' }
// The backend sends one { field, message } detail per bad field (VALIDATION_ERROR).
import { errorMessage } from './api';

const capitalise = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

export function formErrors(err) {
  const fields = {};
  const details = (err && Array.isArray(err.details) && err.details) || [];
  for (const d of details) {
    if (d && d.field && !fields[d.field]) fields[d.field] = capitalise(d.message);
  }
  // Field messages already explain a validation error; otherwise show the API's message.
  const message = Object.keys(fields).length > 0 ? '' : errorMessage(err);
  return { fields, message };
}
