import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/http.js';

const BEAT_MS = 60_000;

// The employee's presence. The FIRST heartbeat is also the load: it answers with the current presence.
// Not paused when the tab is hidden: an employee working in another window must keep receiving tickets. Browsers
// slow hidden timers down (worst case about two minutes), which stays inside the 3-minute online window.
// On a 401 the session is gone: `onUnauthorized` (AuthContext.retry) makes the page send the person to the login.
export function usePresence({ onUnauthorized } = {}) {
  const [state, setState] = useState({ presence: null, error: null });
  const [busy, setBusy] = useState(false);
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  });

  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let timer;

    async function beat() {
      clearTimeout(timer);
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        const { presence } = await api.background.post('/staff/heartbeat');
        if (!stopped) setState({ presence, error: null });
      } catch (error) {
        if (stopped) return;
        if (error.status === 401) {
          stopped = true;
          onUnauthorizedRef.current?.();
          return;
        }
        setState((old) => ({ presence: old.presence, error }));
      } finally {
        inFlight = false;
      }
      if (!stopped) timer = setTimeout(beat, BEAT_MS);
    }

    const onVisible = () => {
      if (!document.hidden) beat();
    };

    beat();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const setPref = useCallback(async (pref) => {
    setBusy(true);
    try {
      const { presence } = await api.post('/staff/presence', { pref });
      setState({ presence, error: null });
    } catch (error) {
      setState((old) => ({ presence: old.presence, error }));
    } finally {
      setBusy(false);
    }
  }, []);

  return { presence: state.presence, error: state.error, busy, setPref };
}
