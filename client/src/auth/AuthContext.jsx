import { createContext, useContext, useEffect, useState } from 'react';
import { api, clearCsrfToken, setCsrfToken } from '../api/http.js';

// Who is logged in (staff only: customers have no accounts). The SERVER decides what each person may do;
// this only decides what to show. Nothing about the session is kept in the browser: the cookie is httpOnly,
// and on every page load we ask the server "who am I?" (GET /staff/me).
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', staff: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false;
    api.get('/staff/me').then(
      ({ staff }) => {
        if (!ignore) setState({ status: 'ready', staff });
      },
      (error) => {
        if (ignore) return;
        // 401 just means "nobody is logged in". Anything else (network, 500) is a real error.
        setState(
          error.status === 401
            ? { status: 'ready', staff: null }
            : { status: 'error', staff: null },
        );
      },
    );
    return () => {
      ignore = true;
    };
  }, [attempt]);

  const value = {
    ...state,
    retry: () => {
      setState({ status: 'loading', staff: null });
      setAttempt((count) => count + 1);
    },
    async login(email, password) {
      const { staff, csrfToken } = await api.post('/staff/login', { email, password });
      setCsrfToken(csrfToken);
      setState({ status: 'ready', staff });
      return staff;
    },
    async changePassword(currentPassword, newPassword) {
      const { csrfToken } = await api.post('/staff/change-password', {
        currentPassword,
        newPassword,
      });
      setCsrfToken(csrfToken);
      setState((old) => ({ ...old, staff: { ...old.staff, mustChangePassword: false } }));
    },
    // After the person edits their own name on /me (T7.5): show it everywhere at once, without a new "who am I?"
    // round trip (which would reload the guards and restart the employee heartbeat). Only the name is kept here:
    // the role and the rest always come from the server.
    renameStaff(fullName) {
      setState((old) => (old.staff ? { ...old, staff: { ...old.staff, fullName } } : old));
    },
    async logout() {
      try {
        await api.post('/staff/logout');
      } finally {
        clearCsrfToken();
        setState({ status: 'ready', staff: null });
      }
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
