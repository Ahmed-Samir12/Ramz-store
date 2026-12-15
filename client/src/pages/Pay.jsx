import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/http.js';
import { Icon } from '../components/Icon.jsx';
import { enabledMethods, PaymentForm } from '../components/PaymentForm.jsx';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { formMessage } from '../lib/apiErrors.js';
import { formatDateTime, formatSar } from '../lib/format.js';

// /pay/:code. Must be opened with a full page load (it has its own CSP that allows Moyasar).
// Payment is only possible in the browser that made the booking (review H6, accepted in the M8 plan): the server
// answers "not found" for any other browser, so a leaked or guessed code cannot be used to start a payment session.
// The message says that plainly, because a customer who opens the link on another phone would otherwise be lost.
const NOT_THIS_BROWSER =
  'لم نتمكن من فتح صفحة الدفع لهذا الطلب. يتم الدفع من نفس المتصفح والجهاز الذي تم منه الحجز. إذا انتهت مهلة الدفع أو كان الرقم غير صحيح، يمكنك إنشاء حجز جديد أو متابعة الطلب من صفحة التتبع.';
// ADR-064: what the customer can expect, from the SERVER's list of enabled methods. Text only, not buttons: the real
// choice happens inside Moyasar's form (Apple Pay button, STC Pay, card fields). Brand names are written as words; the
// official Apple Pay button is drawn by the form itself, as Apple's guidelines require.
const METHOD_LABELS = {
  creditcard: ['مدى', 'Visa', 'Mastercard'],
  applepay: ['Apple Pay'],
  stcpay: ['STC Pay'],
};

function AcceptedMethods({ methods }) {
  return (
    <>
      <ul className="pay-methods" aria-label="طرق الدفع المتاحة">
        {methods.flatMap((method) =>
          METHOD_LABELS[method].map((label) => (
            <li key={label} className="pay-methods__item" lang={/[a-z]/i.test(label) ? 'en' : 'ar'}>
              {label}
            </li>
          )),
        )}
      </ul>
      {methods.includes('applepay') && (
        <p className="pay-hint">يظهر زر Apple Pay عند الدفع من متصفح Safari على أجهزة Apple.</p>
      )}
      {methods.includes('stcpay') && (
        <p className="pay-hint">
          عند اختيار STC Pay أدخل رقم جوالك المسجّل، ثم رمز التحقق الذي يصلك من STC Pay.
        </p>
      )}
    </>
  );
}

export function Pay() {
  usePageTitle('الدفع');
  const { code } = useParams();
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false;
    api.post('/payments/start', { publicCode: code }).then(
      (data) => !ignore && setState({ status: 'ready', data }),
      (error) => !ignore && setState({ status: 'error', error }),
    );
    return () => {
      ignore = true;
    };
  }, [code, attempt]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  return (
    <div className="wrap">
      <header className="svc-head">
        <span className="svc-head__icon tone-purple" aria-hidden="true">
          <Icon name="briefcase" size={30} />
        </span>
        <div>
          <h1>إتمام الدفع</h1>
          <p className="muted">
            رقم الطلب: <span dir="ltr">{code}</span>
          </p>
        </div>
      </header>

      {state.status === 'loading' && (
        <p className="state" role="status">
          جارٍ التحميل…
        </p>
      )}

      {state.status === 'error' && (
        <div className="state state--error" role="alert">
          <p>
            {state.error.code === 'TICKET_NOT_FOUND' ? NOT_THIS_BROWSER : formMessage(state.error)}
          </p>
          {['TICKET_ALREADY_PAID', 'TICKET_EXPIRED', 'TICKET_NOT_FOUND'].includes(
            state.error.code,
          ) ? (
            <Link to="/track" className="btn">
              تتبع طلبك
            </Link>
          ) : (
            <button type="button" className="btn" onClick={retry}>
              إعادة المحاولة
            </button>
          )}
        </div>
      )}

      {state.status === 'ready' && (
        <div className="booking-layout">
          <section className="card" aria-labelledby="pay-title">
            <h2 id="pay-title" className="step__title">
              طريقة الدفع
            </h2>
            <p className="muted">
              تتم عملية الدفع عبر بوابة ميسّر الآمنة، ولا نحفظ بيانات بطاقتك أو محفظتك.
            </p>
            <AcceptedMethods methods={enabledMethods(state.data.form)} />
            <PaymentForm form={state.data.form} publicCode={code} />
          </section>

          <aside className="booking-aside" aria-labelledby="pay-summary">
            <h2 id="pay-summary" className="section-title">
              ملخص الطلب
            </h2>
            <dl className="track-facts">
              <div>
                <dt>الخدمة</dt>
                <dd>{state.data.ticket.serviceName}</dd>
              </div>
              <div>
                <dt>الفرع</dt>
                <dd>{state.data.ticket.branchName}</dd>
              </div>
              <div>
                <dt>الإجمالي</dt>
                <dd>{formatSar(state.data.ticket.totalHalalas)}</dd>
              </div>
              <div>
                <dt>يُلغى الطلب إن لم يُدفع قبل</dt>
                <dd>{formatDateTime(state.data.ticket.expiresAt)}</dd>
              </div>
            </dl>
          </aside>
        </div>
      )}
    </div>
  );
}
