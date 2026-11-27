import { useEffect, useState } from 'react';
import { api } from '../api/http.js';

// Loads one GET path and keeps the three states a page needs:
//   const { data, error, loading, reload } = useApi('/catalog');
// Pass `null` to do nothing (for example a form that only loads data when editing).
// A late answer for an old path is ignored, so quickly changing pages never shows the wrong data.
export function useApi(path) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: null });
  const key = path === null ? null : `${path}|${attempt}`;

  useEffect(() => {
    if (path === null) return undefined;
    let ignore = false;
    api.get(path).then(
      (data) => {
        if (!ignore) setResult({ key, data });
      },
      (error) => {
        if (!ignore) setResult({ key, error });
      },
    );
    return () => {
      ignore = true;
    };
  }, [path, key]);

  const done = path === null || result.key === key;
  return {
    data: done ? result.data : undefined,
    error: done ? result.error : undefined,
    loading: !done,
    reload: () => setAttempt((count) => count + 1),
  };
}
