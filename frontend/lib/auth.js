// Owner: M3 (task 3.2). Saved login session for the browser.
//
// The five functions below keep the names and meanings of M2's stub (task 3.1),
// so every page that already uses them keeps working:
//   getToken()            saved token, or null (also null once the token has expired)
//   getUser()             saved user object { id, name, email, role }, or null
//   saveSession(t, user)  store both after login or signup
//   clearSession()        forget both (log out)
//   requireAuth(router)   send the user to /login when there is no valid token;
//                         returns true when logged in
// Plus one helper for the login page: safeNextPath(value).
const TOKEN_KEY = 'campusbook_token';
const USER_KEY = 'campusbook_user';

function storage() {
  if (typeof window === 'undefined') return null; // server render: no browser storage
  try {
    return window.localStorage;
  } catch {
    return null; // storage blocked (private mode, strict browser settings)
  }
}

function read(key) {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

// lib/useSession.js listens for the "storage" event, which browsers only fire in
// OTHER tabs. Firing it here too makes the Nav update in this tab straight away.
function announceChange() {
  try {
    window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY }));
  } catch {
    /* very old browser: the Nav updates on the next navigation instead */
  }
}

// Reads the "exp" (expiry, in seconds) from the JWT's middle part. This does NOT
// check the signature: only the backend can do that. It only lets the app notice
// an expired session before sending a request that would be refused anyway.
function tokenExpiry(token) {
  try {
    const part = token.split('.')[1];
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const exp = JSON.parse(json).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null; // not a JWT we can read; let the backend decide
  }
}

function isExpired(token) {
  const expiresAt = tokenExpiry(token);
  return expiresAt !== null && Date.now() >= expiresAt;
}

export function getToken() {
  const token = read(TOKEN_KEY);
  if (!token || isExpired(token)) return null;
  return token;
}

export function getUser() {
  if (!getToken()) return null; // no user without a valid session
  const raw = read(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveSession(token, user) {
  const s = storage();
  if (!s) return; // storage blocked: the user will have to log in on each visit
  try {
    s.setItem(TOKEN_KEY, token);
    s.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    return; // storage full or blocked
  }
  announceChange();
}

export function clearSession() {
  const s = storage();
  if (!s) return;
  try {
    s.removeItem(TOKEN_KEY);
    s.removeItem(USER_KEY);
  } catch {
    return;
  }
  announceChange();
}

// Only same-site paths are allowed as a place to return to after login, so a
// link like /login?next=https://evil.example can't send users to another site.
export function safeNextPath(value) {
  if (typeof value !== 'string') return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  return value;
}

export function requireAuth(router) {
  if (getToken()) return true;

  // An expired session leaves an old token behind: remove it.
  if (read(TOKEN_KEY)) clearSession();

  let next = '';
  if (typeof window !== 'undefined') {
    const here = window.location.pathname + window.location.search;
    if (safeNextPath(here) && !here.startsWith('/login')) next = `?next=${encodeURIComponent(here)}`;
  }
  router.replace(`/login${next}`);
  return false;
}
