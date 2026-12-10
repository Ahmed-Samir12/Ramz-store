import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/http.js';
import { Field } from '../../components/Field.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { fieldErrors, formMessage } from '../../lib/apiErrors.js';
import { formatDateTime, formatSar } from '../../lib/format.js';
import { needsAPerson, refundReason } from '../../lib/refunds.js';
import { statusInfo } from '../../lib/ticketStatus.js';

// The refund queue (T4.10, ADR-035). The server decides what is listed and what an action does; this page only
// shows it. Retry and queue are safe to repeat: the refund worker always asks Moyasar first (ADR-034). "Close by
// hand" (ADR-059) is the one final action: it asks for a note and never reaches Moyasar.
export function RefundsPage() {
  usePageTitle('الاستردادات');
  const { data, error, loading, reload } = useApi('/admin/refunds');
  const [busy, setBusy] = useState(null); // 'refund-5' | 'ticket-9'
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState('');

  // ADR-059: the refund being closed by hand (its row), and the admin's note.
  const [closing, setClosing] = useState(null);
  const [note, setNote] = useState('');
  const [noteProblem, setNoteProblem] = useState(null);

  async function act(key, path, message, body) {
    setBusy(key);
    setProblem(null);
    setDone('');
    try {
      await api.post(path, body);
      setDone(message);
      return true;
    } catch (err) {
      setProblem(err);
      return false;
    } finally {
      setBusy(null);
      reload(); // the list may have changed whatever the answer was
    }
  }

  function startClosing(row) {
    setClosing(row);
    setNote('');
    setNoteProblem(null);
    setDone('');
  }

  async function confirmClose(event) {
    event.preventDefault();
    if (note.trim().length < 10) {
      setNoteProblem('اكتب سبب الإغلاق وكيف أُعيد المبلغ (10 أحرف على الأقل).');
      return;
    }
    setNoteProblem(null);
    const ok = await act(
      `close-${closing.refundId}`,
      `/admin/refunds/${closing.refundId}/close`,
      `أُغلق الاسترداد للطلب ${closing.ticketCode} يدوياً وسُجّل الطلب مستردّاً.`,
      { note },
    );
    if (ok) setClosing(null);
  }

  const failed = data?.failedRefunds ?? [];
  const timedOut = data?.timedOutWithoutRefund ?? [];

  return (
    <section aria-labelledby="refunds-title">
      <h2 id="refunds-title" className="section-title">
        الاستردادات
      </h2>
      <p className="muted">
        هنا الاستردادات التي عجز النظام عن إتمامها وتحتاج متابعة. إعادة المحاولة آمنة: يسأل النظام
        بوابة الدفع أولاً ولا يردّ المبلغ مرتين.
      </p>

      {loading && !data && (
        <p className="state" role="status">
          جارٍ التحميل…
        </p>
      )}
      {error && (
        <p className="alert" role="alert">
          {formMessage(error)}
        </p>
      )}
      {problem && (
        <p className="alert" role="alert">
          {formMessage(problem)}
        </p>
      )}
      {done && (
        <p className="state" role="status">
          {done}
        </p>
      )}

      {data && (
        <>
          <h3 className="section-title">استردادات تعثّرت ({failed.length})</h3>
          {failed.length === 0 ? (
            <p className="state">لا توجد استردادات متعثرة.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">استردادات تعثّرت</caption>
                <thead>
                  <tr>
                    <th scope="col">الطلب</th>
                    <th scope="col">المبلغ</th>
                    <th scope="col">السبب</th>
                    <th scope="col">المحاولات</th>
                    <th scope="col">حالة الطلب</th>
                    <th scope="col">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {failed.map((row) => (
                    <tr key={row.refundId}>
                      <td>
                        {row.ticketCode}
                        <br />
                        <span className="muted">
                          {row.serviceName} · {row.branchName}
                        </span>
                      </td>
                      <td>{row.amountHalalas ? formatSar(row.amountHalalas) : 'غير مسجل'}</td>
                      <td>
                        {refundReason(row.lastErrorCode)}
                        {needsAPerson(row.lastErrorCode) && (
                          <>
                            <br />
                            <span className="muted">
                              راجع الدفعة في لوحة موسيار ثم أعد المحاولة، أو أغلقه يدوياً إذا أُعيد
                              المبلغ خارج النظام.
                            </span>
                          </>
                        )}
                      </td>
                      <td>{row.attempts}</td>
                      <td>{statusInfo(row.ticketStatus).label}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn--small"
                          disabled={busy !== null}
                          aria-label={`إعادة محاولة الاسترداد للطلب ${row.ticketCode}`}
                          onClick={() =>
                            act(
                              `refund-${row.refundId}`,
                              `/admin/refunds/${row.refundId}/retry`,
                              `أُعيد الاسترداد للطلب ${row.ticketCode} إلى الطابور.`,
                            )
                          }
                        >
                          إعادة المحاولة
                        </button>{' '}
                        <button
                          type="button"
                          className="btn btn--small btn--ghost"
                          disabled={busy !== null}
                          aria-label={`إغلاق الاسترداد يدوياً للطلب ${row.ticketCode}`}
                          onClick={() => startClosing(row)}
                        >
                          إغلاق يدوي
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {closing && (
            <CloseRefundForm
              row={closing}
              note={note}
              onNote={setNote}
              error={noteProblem ?? fieldErrors(problem)?.note}
              busy={busy !== null}
              onSubmit={confirmClose}
              onCancel={() => setClosing(null)}
            />
          )}

          <h3 className="section-title">طلبات انتهت مهلتها بلا استرداد ({timedOut.length})</h3>
          {timedOut.length === 0 ? (
            <p className="state">لا توجد طلبات من هذا النوع.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">طلبات انتهت مهلتها بلا استرداد</caption>
                <thead>
                  <tr>
                    <th scope="col">الطلب</th>
                    <th scope="col">انتهت المهلة</th>
                    <th scope="col">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {timedOut.map((row) => (
                    <tr key={row.ticketId}>
                      <td>
                        {row.ticketCode}
                        <br />
                        <span className="muted">
                          {row.serviceName} · {row.branchName}
                        </span>
                      </td>
                      <td>{formatDateTime(row.timedOutAt)}</td>
                      <td>
                        {row.canQueue ? (
                          <button
                            type="button"
                            className="btn btn--small"
                            disabled={busy !== null}
                            aria-label={`إنشاء طلب استرداد للطلب ${row.ticketCode}`}
                            onClick={() =>
                              act(
                                `ticket-${row.ticketId}`,
                                `/admin/tickets/${row.ticketId}/queue-refund`,
                                `أُضيف الطلب ${row.ticketCode} إلى طابور الاسترداد.`,
                              )
                            }
                          >
                            إنشاء طلب استرداد
                          </button>
                        ) : (
                          <span className="muted">
                            لا توجد دفعة مدفوعة مسجلة. راجع لوحة موسيار يدوياً.
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ADR-059: closing a refund by hand is a statement about money ("the customer has the money back"), so it asks for
// the reason in words and says plainly what will happen. Nothing is sent to Moyasar or to the customer.
function CloseRefundForm({ row, note, onNote, error, busy, onSubmit, onCancel }) {
  const headingRef = useRef(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, [row.refundId]);

  return (
    <form className="card refund-close" onSubmit={onSubmit} aria-labelledby="refund-close-title">
      <h3 id="refund-close-title" ref={headingRef} tabIndex={-1}>
        إغلاق الاسترداد يدوياً للطلب {row.ticketCode}
      </h3>
      <p>
        استخدم هذا فقط إذا أُعيد المبلغ
        {row.amountHalalas ? ` (${formatSar(row.amountHalalas)})` : ''} للعميل خارج النظام، مثل
        تحويل بنكي أو استرداد من لوحة موسيار، أو إذا كانت الدفعة تجريبية لم يُحصَّل فيها مال.
      </p>
      <ul className="muted">
        <li>لن يتواصل النظام مع موسيار ولن يرسل بريداً للعميل.</li>
        <li>سيُسجَّل الطلب «مستردّاً» ويُحسب المبلغ في الإحصاءات مبلغاً مستردّاً.</li>
        <li>يُحفظ اسمك والوقت والسبب في سجل الطلب وسجل التدقيق، ولا يمكن التراجع.</li>
      </ul>
      <Field
        label="سبب الإغلاق وكيف أُعيد المبلغ"
        name="note"
        as="textarea"
        rows={3}
        maxLength={500}
        value={note}
        onChange={(_, value) => onNote(value)}
        error={error}
        hint="مثال: أُعيد المبلغ بتحويل بنكي برقم مرجع 12345 بتاريخ اليوم."
        required
      />
      <div className="actions">
        <button type="submit" className="btn btn--small" disabled={busy}>
          تأكيد الإغلاق
        </button>
        <button type="button" className="btn btn--small btn--ghost" onClick={onCancel}>
          إلغاء
        </button>
      </div>
    </form>
  );
}
