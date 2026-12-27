'use client';
// Reads the saved session through the five functions in lib/auth.js, so it keeps
// working when M3 replaces that file. Re-renders when another tab logs in or out,
// and picks up a change after navigation because the component re-renders then.
import { useMemo, useSyncExternalStore } from 'react';
import { getToken, getUser } from './auth';

function subscribe(onChange) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}
const snapshot = () => JSON.stringify({ token: getToken(), user: getUser() });
const serverSnapshot = () => JSON.stringify({ token: null, user: null });

export function useSession() {
  const raw = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return useMemo(() => JSON.parse(raw), [raw]); // { token, user }
}
