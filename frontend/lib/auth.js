// STUB owned by M2 (task 3.1). M3 replaces the function bodies in task 3.2
// and keeps exactly these five names and meanings:
//   getToken()            saved token, or null
//   getUser()             saved user object, or null
//   saveSession(t, user)  store both after login or signup
//   clearSession()        forget both (log out)
//   requireAuth(router)   redirect to /login when there is no token; returns true when logged in
const TOKEN_KEY = 'campusbook_token';
const USER_KEY = 'campusbook_user';

function read(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage blocked or unavailable
  }
}

export function getToken() {
  if (typeof window === 'undefined') return null;
  return read(TOKEN_KEY) || null;
}

export function getUser() {
  if (typeof window === 'undefined') return null;
  const raw = read(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveSession(token, user) {
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
    window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    /* storage blocked: the user will simply have to log in again */
  }
}

export function clearSession() {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(USER_KEY);
  } catch {
    /* nothing to clear */
  }
}

export function requireAuth(router) {
  if (getToken()) return true;
  router.replace('/login');
  return false;
}
