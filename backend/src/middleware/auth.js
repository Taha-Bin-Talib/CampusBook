// Owner: M3 (task 2.2). JWT helpers and route-protection middleware.
//
//   signToken(user)  -> a JWT holding { sub: userId, role }, valid for 7 days
//   requireAuth      -> 401 unless the request has a valid "Authorization: Bearer <token>";
//                       on success sets req.user = { id, role }
//   requireAdmin     -> 403 unless req.user.role is ADMIN (use after requireAuth)
import jwt from 'jsonwebtoken';
import { AppError } from '../lib/errors.js';

const TOKEN_LIFETIME = '7d';
// Only HS256 is accepted. Without this list a token with "alg: none" (no signature)
// could be accepted by an older library; pinning the algorithm closes that door.
const ALGORITHMS = ['HS256'];

// Read the secret on every call, not once at start-up, so a missing secret is caught
// as an error instead of silently signing with "undefined".
function secret() {
  const value = process.env.JWT_SECRET;
  if (!value) {
    // A plain Error (not AppError): the error handler answers 500 INTERNAL and logs it.
    throw new Error('JWT_SECRET is not set');
  }
  return value;
}

export function signToken(user) {
  return jwt.sign({ sub: String(user.id), role: user.role }, secret(), {
    algorithm: 'HS256',
    expiresIn: TOKEN_LIFETIME,
  });
}

export function requireAuth(req, _res, next) {
  const header = req.get('Authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new AppError('UNAUTHENTICATED', 401, 'Please log in to continue.'));
  }

  let key;
  try {
    key = secret();
  } catch (err) {
    return next(err); // misconfigured server: 500, never a pass
  }

  try {
    const payload = jwt.verify(token, key, { algorithms: ALGORITHMS });
    const id = Number(payload.sub);
    if (!Number.isInteger(id) || id <= 0) {
      return next(new AppError('UNAUTHENTICATED', 401, 'Please log in to continue.'));
    }
    req.user = { id, role: payload.role };
    return next();
  } catch (err) {
    if (err && err.name === 'TokenExpiredError') {
      return next(new AppError('UNAUTHENTICATED', 401, 'Your session has expired. Please log in again.'));
    }
    return next(new AppError('UNAUTHENTICATED', 401, 'Please log in to continue.'));
  }
}

export function requireAdmin(req, _res, next) {
  if (!req.user) {
    return next(new AppError('UNAUTHENTICATED', 401, 'Please log in to continue.'));
  }
  if (req.user.role !== 'ADMIN') {
    return next(new AppError('FORBIDDEN', 403, 'Only lab attendants (admins) can do this.'));
  }
  return next();
}
