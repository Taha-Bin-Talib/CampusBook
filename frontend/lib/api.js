// Small fetch wrapper for the CampusBook API (5.6 in AGENTS.md).
//   const data = await api.get('/api/resources');
//   const booking = await api.post('/api/bookings', { items, start, end });
// It adds the base URL and the JWT, parses JSON, and throws an ApiError whose
// .message is the API's own error.message, so pages can show it to the user.
import { getToken } from './auth';

const BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'UNKNOWN', details = [] } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function api(path, { method = 'GET', body, auth = true, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = auth ? getToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err; // the caller cancelled on purpose
    throw new ApiError('Cannot reach the server. Check your connection and try again.', {
      code: 'NETWORK_ERROR',
    });
  }

  let data = null;
  try {
    const text = await res.text();
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const e = data && data.error;
    throw new ApiError(
      (e && e.message) || `The server sent an unexpected response (status ${res.status}).`,
      { status: res.status, code: (e && e.code) || 'HTTP_ERROR', details: (e && e.details) || [] },
    );
  }
  return data;
}

api.get = (path, opts) => api(path, { ...opts, method: 'GET' });
api.post = (path, body, opts) => api(path, { ...opts, method: 'POST', body });
api.del = (path, opts) => api(path, { ...opts, method: 'DELETE' });

// Text that is safe to show on screen for any thrown value.
export function errorMessage(err) {
  if (err instanceof ApiError) return err.message;
  return 'Something went wrong. Please try again.';
}
