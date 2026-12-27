'use client';
// Loads JSON from the API and tells you whether it is loading, failed or done.
//   const { data, error, loading } = useApiData('/api/resources', reloadCount);
// Pass null as path to skip. Change reloadKey to fetch again (for a Retry button).
// A stale answer from an older path is never returned.
import { useEffect, useState } from 'react';
import { api } from './api';

export function useApiData(path, reloadKey = 0) {
  const [result, setResult] = useState({ path: null, reloadKey: null, data: null, error: null });

  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    api
      .get(path, { signal: controller.signal })
      .then((data) => setResult({ path, reloadKey, data, error: null }))
      .catch((error) => {
        if (error && error.name === 'AbortError') return;
        setResult({ path, reloadKey, data: null, error });
      });
    return () => controller.abort();
  }, [path, reloadKey]);

  const loading = Boolean(path) && (result.path !== path || result.reloadKey !== reloadKey);
  return {
    data: loading ? null : result.data,
    error: loading ? null : result.error,
    loading,
  };
}
