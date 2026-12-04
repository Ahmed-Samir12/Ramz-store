import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { api } from '../api/http.js';
import { CopyCode } from '../components/CopyCode.jsx';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { formMessage } from '../lib/apiErrors.js';

const POLL_MS = 5000;
const MAX_POLLS = 24; // 2 minutes

// /pay/:code/return?id=...  Moyasar also appends ?status= and ?message=: both are IGNORED (anyone can edit a URL).
// The server fetches the payment from Moyasar and answers with the real outcome.
export function PayReturn() {
  usePageTitle('نتيجة الدفع');
  const { code } = useParams();
  const [params] = useSearchParams();
  const gatewayId = params.get('id');
  const [state, setState] = useState({ status: 'checking' });

  useEffect(() => {
    if (!gatewayId) return undefined;
    let stopped = false;
    let timer;
    let polls = 0;

    async function check() {
      try {
        const result = await api.post('/payments/status', {
          publicCode: code,
          gatewayPaymentId: gatewayId,
        });
        if (stopped) return;
        polls += 1;
        if (result.status === 'pending' && polls < MAX_POLLS) {
          setState({ status: 'pending' });
          timer = setTimeout(check, POLL_MS);
          return;
        }
        setState({ status: result.status === 'pending' ? 'slow' : result.status });
      } catch (error) {
        if (!stopped) setState({ status: 'error', error });
      }
    }

    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [code, gatewayId]);

  const status = gatewayId ? state.status : 'missing';

  return (
    <div className="wrap">
      <section className="booking-success" aria-live="polite">
        {(status === 'checking' || status === 'pending') && (
          <p className="state" role="status">
            جارٍ التحقق من عملية الدفع…
          </p>
        )}

        {status === 'paid' && (
          <>
            <p className="booking-success__mark" aria-hidden="true">
              ✓
            </p>
            <h1>تم الدفع بنجاح</h1>
            <p>سيُسند طلبك إلى أحد موظفي الفرع، ويمكنك متابعته برقم الطلب ورقم جوالك.</p>
            <CopyCode code={code} />
            <div className="actions booking-success__actions">
              <Link to="/track" className="btn">
                تتبع طلبك
              </Link>
            </div>
          </>
        )}

        {status === 'failed' && (
          <>
            <h1>لم تتم عملية الدفع</h1>
            <p>لم يُخصم أي مبلغ. يمكنك المحاولة مرة أخرى قبل انتهاء مهلة الطلب.</p>
            <div className="actions booking-success__actions">
              {/* reloadDocument: the payment page needs its own CSP (full page load). */}
              <Link to={`/pay/${code}`} reloadDocument className="btn">
                حاول مرة أخرى
              </Link>
            </div>
          </>
        )}

        {status === 'refund' && (
          <>
            <h1>تعذّر إتمام الطلب</h1>
            <p>
              وصلنا المبلغ لكن تعذّر استخدامه لهذا الطلب. سنتواصل معك لإعادته، وقد يستغرق وصوله إلى
              حسابك البنكي عدة أيام. للاستفسار تواصل مع الفرع وأعطهم رقم الطلب.
            </p>
            <CopyCode code={code} />
          </>
        )}

        {status === 'slow' && (
          <>
            <h1>لم يصلنا التأكيد بعد</h1>
            <p>إن خُصم المبلغ فسيتم تأكيد طلبك تلقائياً خلال دقائق. تابع حالته من صفحة التتبع.</p>
            <Link to="/track" className="btn">
              تتبع طلبك
            </Link>
          </>
        )}

        {(status === 'error' || status === 'missing') && (
          <div className="state state--error" role="alert">
            <p>
              {status === 'missing'
                ? 'رابط الرجوع من بوابة الدفع غير مكتمل.'
                : formMessage(state.error)}
            </p>
            <Link to="/track" className="btn">
              تتبع طلبك
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
