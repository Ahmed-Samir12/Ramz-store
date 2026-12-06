import { useState } from 'react';
import { api } from '../../api/http.js';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formMessage } from '../../lib/apiErrors.js';
import { formatDateTime, formatSar } from '../../lib/format.js';
import { needsAPerson, refundReason } from '../../lib/refunds.js';
import { statusInfo } from '../../lib/ticketStatus.js';

// The refund queue (T4.10, ADR-035). The server decides what is listed and what an action does; this page only
// shows it. Both actions are safe to repeat: the refund worker always asks Moyasar first (ADR-034).
export function RefundsPage() {
  usePageTitle('الاستردادات');
  const { data, error, loading, reload } = useApi('/admin/refunds');
  const [busy, setBusy] = useState(null); // 'refund-5' | 'ticket-9'
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState('');

  async function act(key, path, message) {
    setBusy(key);
    setProblem(null);
    setDone('');
    try {
      await api.post(path);
      setDone(message);
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(null);
      reload(); // the list may have changed whatever the answer was
    }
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
                              راجع الدفعة في لوحة موسيار ثم أعد المحاولة.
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
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
