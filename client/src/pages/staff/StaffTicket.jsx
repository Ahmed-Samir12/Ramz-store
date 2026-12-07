import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../../api/http.js';
import { Countdown } from '../../components/Countdown.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formMessage } from '../../lib/apiErrors.js';
import { formatDateTime } from '../../lib/format.js';
import { answerText, isOpen, safeWhatsAppUrl, staffStatus } from '../../lib/staffTicket.js';

// One of the employee's tickets (T4.6, T4.7): the customer's answers, the countdown, Start and Complete, and, once
// completed, the button that opens WhatsApp with the prepared message (ADR-012). The server decides what may happen:
// it refuses a Start or Complete after the deadline or from the wrong state, and this page then reloads the truth.
export function StaffTicket() {
  const { code } = useParams();
  usePageTitle(`الطلب ${code}`);
  const { data, error, loading, reload } = useApi(`/staff/tickets/${encodeURIComponent(code)}`);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmingNotify, setConfirmingNotify] = useState(false);

  async function act(action) {
    setBusy(true);
    setProblem(null);
    try {
      await api.post(`/staff/tickets/${encodeURIComponent(code)}/${action}`);
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(false);
      setConfirming(false);
      setConfirmingNotify(false);
      reload(); // whatever the answer was, show the ticket as the server has it now
    }
  }

  if (loading && !data) {
    return (
      <p className="state" role="status">
        جارٍ التحميل…
      </p>
    );
  }
  if (error && !data) {
    return (
      <div className="state state--error" role="alert">
        <p>{error.status === 404 ? 'لم نجد هذا الطلب ضمن طلباتك.' : formMessage(error)}</p>
        <Link to="/staff">العودة إلى لوحتي</Link>
      </div>
    );
  }
  if (!data) return null;

  const { ticket, serverNow } = data;
  const info = staffStatus(ticket.status);
  const whatsapp = safeWhatsAppUrl(ticket.whatsappUrl);

  return (
    <section className="card ticket-detail" aria-labelledby="ticket-title">
      <p>
        <Link to="/staff">← طلباتي</Link>
      </p>
      <h2 id="ticket-title">{ticket.publicCode}</h2>
      <p>
        <span className={`presence presence--${info.tone}`}>{info.label}</span>
      </p>
      <p>
        {ticket.serviceName} · {ticket.branchName}
      </p>
      <p>العميل: {ticket.customerName}</p>
      {isOpen(ticket.status) && (
        <p>
          الوقت المتبقي: <Countdown dueAt={ticket.dueAt} serverNow={serverNow} />
        </p>
      )}
      {ticket.status === 'COMPLETED' && (
        <p className="muted">اكتمل في {formatDateTime(ticket.completedAt)}</p>
      )}

      <h3>بيانات الطلب</h3>
      {ticket.answers.length === 0 ? (
        <p className="muted">لا توجد بيانات إضافية.</p>
      ) : (
        <dl className="answers">
          {ticket.answers.map((answer) => (
            <div key={answer.name} className="answers__row">
              <dt>{answer.label}</dt>
              <dd>{answerText(answer.value)}</dd>
            </div>
          ))}
        </dl>
      )}

      {problem && (
        <p className="alert" role="alert">
          {formMessage(problem)}
        </p>
      )}
      {error && data && (
        <p className="alert" role="alert">
          تعذّر تحديث الطلب. {formMessage(error)}
        </p>
      )}

      <div className="actions">
        {ticket.status === 'ASSIGNED' && (
          <button type="button" className="btn" disabled={busy} onClick={() => act('start')}>
            بدء العمل
          </button>
        )}

        {ticket.status === 'IN_PROGRESS' &&
          (confirming ? (
            <>
              <p role="alert">هل أنهيت الخدمة فعلاً؟ لا يمكن التراجع بعد الإنهاء.</p>
              <button type="button" className="btn" disabled={busy} onClick={() => act('complete')}>
                تأكيد الإنهاء
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                رجوع
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              إنهاء الطلب
            </button>
          ))}
      </div>

      {ticket.status === 'COMPLETED' && (
        <div className="notify">
          <h3>إبلاغ العميل</h3>
          {whatsapp ? (
            <>
              <p>
                رقم العميل: <bdi dir="ltr">{ticket.customerPhone}</bdi>
              </p>
              <a className="btn" href={whatsapp} target="_blank" rel="noopener noreferrer">
                إبلاغ العميل عبر واتساب
              </a>
              <p className="muted">
                سيُفتح واتساب برسالة جاهزة. أرسلها من هاتفك: لا يرسل النظام أي رسالة بنفسه.
              </p>
            </>
          ) : (
            <p className="alert" role="alert">
              رقم جوال العميل غير صالح لإنشاء رابط واتساب. تواصل مع الإدارة.
            </p>
          )}

          {ticket.notifiedAt ? (
            <p className="notify__done" role="status">
              تم إبلاغ العميل في {formatDateTime(ticket.notifiedAt)}
              {ticket.notifiedBy?.name ? ` بواسطة ${ticket.notifiedBy.name}` : ''}.
            </p>
          ) : (
            <div className="actions">
              {/* ADR-012: the system cannot see the WhatsApp message, so this is a separate, deliberate confirmation. */}
              {confirmingNotify ? (
                <>
                  <p role="alert">هل أرسلت الرسالة للعميل فعلاً؟</p>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => act('notified')}
                  >
                    نعم، تم الإرسال
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    disabled={busy}
                    onClick={() => setConfirmingNotify(false)}
                  >
                    رجوع
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={busy}
                  onClick={() => setConfirmingNotify(true)}
                >
                  تم إبلاغ العميل
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
