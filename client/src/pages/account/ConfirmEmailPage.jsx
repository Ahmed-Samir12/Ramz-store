import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { api } from '../../api/http.js';
import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import { Loader } from '../../components/Loader.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formMessage } from '../../lib/apiErrors.js';

const TOKEN = /^#token=([A-Za-z0-9_-]{43})$/;

// The page the email-change link opens (ADR-047): /me/confirm-email#token=...
// The token is in the FRAGMENT, which browsers never send to a server. This page reads it once, removes it from the
// address bar and the history entry at once (replace), then posts it from the logged-in session. The server checks it
// belongs to THIS account's pending change; a link opened in someone else's session does nothing.
export function ConfirmEmailPage() {
  usePageTitle('تأكيد البريد الإلكتروني');
  const location = useLocation();
  const navigate = useNavigate();
  // Read once, on the first render: the effect below removes it from the URL.
  const [token] = useState(() => TOKEN.exec(location.hash)?.[1] ?? null);
  const [state, setState] = useState(() =>
    token
      ? { status: 'working' }
      : { status: 'error', message: formMessage({ code: 'EMAIL_CONFIRMATION_INVALID' }) },
  );
  const started = useRef(false); // one request, even when React runs the effect twice in development

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    navigate('/me/confirm-email', { replace: true }); // the token leaves the URL and the history
    if (!token) return;
    api
      .post('/me/email/confirm', { token })
      .then(({ account }) => setState({ status: 'done', email: account.email }))
      .catch((error) => setState({ status: 'error', message: formMessage(error) }));
  }, [token, navigate]);

  return (
    <>
      <DashboardHeader title="تأكيد البريد الإلكتروني" />
      <section className="account-card" aria-live="polite">
        {state.status === 'working' && <Loader label="جارٍ تأكيد البريد…" />}
        {state.status === 'done' && (
          <p className="notice notice--ok" role="status">
            تم تأكيد بريدك الجديد <bdi dir="ltr">{state.email}</bdi>. استخدمه من الآن لتسجيل الدخول.
          </p>
        )}
        {state.status === 'error' && (
          <p className="alert" role="alert">
            {state.message}
          </p>
        )}
        {state.status !== 'working' && (
          <Link className="btn btn--ghost btn--small" to="/me">
            العودة إلى حسابي
          </Link>
        )}
      </section>
    </>
  );
}
