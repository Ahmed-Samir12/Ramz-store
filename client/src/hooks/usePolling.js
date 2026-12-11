import { useEffect, useState } from 'react';
import { api } from '../api/http.js';

// Loads a GET path now and then every `intervalMs`, KEEPING the last answer while the next one loads.
//   const { data, error, reload } = usePolling('/admin/availability', 15_000);   // reload(): fetch again right now
// - Never two requests at once. Waits while the tab is hidden and refreshes the moment it is visible again.
// - A failed refresh keeps the old data and sets `error` (the page can say "could not update").
// - 401 and 403 stop the polling: the session is gone, hammering the server will not bring it back.
// - `updatedAt`: when the data shown was received (a Date; a failed refresh leaves it alone, so it never claims a fresh
//   answer it did not get). `fetching`: a request is in flight (for a quiet "updating" hint; data stays visible).
export function usePolling(path, intervalMs) {
  const [state, setState] = useState({ data: undefined, error: undefined, updatedAt: undefined });
  const [fetching, setFetching] = useState(false);
  const [reloads, setReloads] = useState(0); // bumping it restarts the loop, which fetches at once

  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let timer;
    let first = true; // the first load is the person opening the page; later ticks are background refreshes

    async function tick() {
      clearTimeout(timer);
      if (stopped || inFlight) return;
      if (document.hidden) {
        timer = setTimeout(tick, intervalMs);
        return;
      }
      inFlight = true;
      setFetching(true);
      try {
        const background = !first;
        first = false;
        const data = await api.get(path, { background });
        if (!stopped) setState({ data, error: undefined, updatedAt: new Date() });
      } catch (error) {
        if (error.status === 401 || error.status === 403) stopped = true;
        if (!stopped || error.status === 401 || error.status === 403) {
          setState((old) => ({ ...old, error }));
        }
      } finally {
        inFlight = false;
        setFetching(false);
      }
      if (!stopped) timer = setTimeout(tick, intervalMs);
    }

    const onVisible = () => {
      if (!document.hidden) tick();
    };

    tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [path, intervalMs, reloads]);

  return { ...state, fetching, reload: () => setReloads((count) => count + 1) };
}
