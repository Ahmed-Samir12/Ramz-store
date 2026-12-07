import { useState } from 'react';
import { api } from '../../api/http.js';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formMessage } from '../../lib/apiErrors.js';
import { formatDateTime } from '../../lib/format.js';
import { emailReason, formatMinutes } from '../../lib/notifications.js';
import { safeWhatsAppUrl } from '../../lib/staffTicket.js';

const WINDOWS = [7, 30, 90];

// T5.5/T5.6 (ADR-041, product decision 5): addresses we stopped emailing (a permanent bounce or a spam complaint).
// Masked by the server; the full address is loaded only when the admin asks, and every load is audited.
function EmailProblems() {
  const { data, error, loading } = useApi('/admin/email-problems?limit=50');
  const [revealed, setRevealed] = useState({}); // ticketId -> address
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);

  async function reveal(ticketId) {
    setBusy(ticketId);
    setProblem(null);
    try {
      const answer = await api.get(`/admin/tickets/${ticketId}/email`);
      setRevealed((all) => ({ ...all, [ticketId]: answer.email }));
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="email-problems-title">
      <h3 id="email-problems-title" className="section-title">
        عناوين بريد لا نرسل إليها
      </h3>
      <p className="muted">
        ارتدّت رسائلها نهائياً أو اشتكى صاحبها. لن تُرسل لها رسائل أخرى؛ أبلغ العميل عبر واتساب إن
        لزم.
      </p>
      {loading && !data && (
        <p className="state" role="status">
          جارٍ التحميل…
        </p>
      )}
      {error && <p className="alert">تعذّر تحميل مشاكل البريد: {formMessage(error)}</p>}
      {problem && <p className="alert">{formMessage(problem)}</p>}
      {data &&
        (data.items.length === 0 ? (
          <p className="state">لا توجد مشاكل في البريد.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">عناوين بريد موقوفة، الأحدث أولاً</caption>
              <thead>
                <tr>
                  <th scope="col">الطلب</th>
                  <th scope="col">البريد</th>
                  <th scope="col">السبب</th>
                  <th scope="col">آخر حدث</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={`${item.maskedEmail}-${item.ticketId}`}>
                    <td>{item.publicCode ?? '—'}</td>
                    <td>
                      <bdi dir="ltr">{revealed[item.ticketId] ?? item.maskedEmail}</bdi>
                      {item.ticketId && !revealed[item.ticketId] && (
                        <>
                          {' '}
                          <button
                            type="button"
                            className="btn btn--small btn--ghost"
                            disabled={busy !== null}
                            aria-label={`إظهار البريد كاملاً للطلب ${item.publicCode}`}
                            onClick={() => reveal(item.ticketId)}
                          >
                            إظهار
                          </button>
                        </>
                      )}
                    </td>
                    <td>{emailReason(item.reason)}</td>
                    <td>{formatDateTime(item.lastSeenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  );
}

// The customer's contact for one ticket, loaded only when the admin asks (every load is audited on the server,
// product decision 2).
function Contact({ contact }) {
  const whatsapp = safeWhatsAppUrl(contact.whatsappUrl);
  return (
    <div className="notify">
      <p>العميل: {contact.customerName}</p>
      <p>
        الجوال: <bdi dir="ltr">{contact.customerPhone}</bdi>
      </p>
      {whatsapp ? (
        <a className="btn btn--small" href={whatsapp} target="_blank" rel="noopener noreferrer">
          إبلاغ العميل عبر واتساب
        </a>
      ) : (
        <p className="alert" role="alert">
          رقم الجوال غير صالح لإنشاء رابط واتساب.
        </p>
      )}
    </div>
  );
}

// T5.3 (ADR-012, ADR-039): how long customers wait to be told their service is ready, and who is still waiting. An
// admin can open the contact (audited) and mark a ticket notified after sending the message. The server decides all
// numbers and the "late" flag.
export function NotificationsPage() {
  usePageTitle('إبلاغ العملاء');
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useApi(`/admin/reports/notifications?days=${days}`);
  const [contacts, setContacts] = useState({}); // ticketId -> contact
  const [confirming, setConfirming] = useState(null); // ticketId
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState('');

  async function showContact(ticketId) {
    setBusy(ticketId);
    setProblem(null);
    try {
      const contact = await api.get(`/admin/tickets/${ticketId}/contact`);
      setContacts((all) => ({ ...all, [ticketId]: contact }));
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(null);
    }
  }

  async function markNotified(row) {
    setBusy(row.ticketId);
    setProblem(null);
    setDone('');
    try {
      await api.post(`/admin/tickets/${row.ticketId}/notified`);
      setDone(`سُجّل إبلاغ العميل للطلب ${row.publicCode}.`);
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(null);
      setConfirming(null);
      reload(); // the list changed whatever the answer was
    }
  }

  const outstanding = data?.outstanding;

  return (
    <section aria-labelledby="notifications-title">
      <h2 id="notifications-title" className="section-title">
        إبلاغ العملاء
      </h2>
      <p className="muted">
        المدة بين إكمال الطلب وإبلاغ العميل عبر واتساب، والطلبات المكتملة التي لم يُبلَّغ أصحابها
        بعد.
      </p>

      <label>
        الفترة{' '}
        <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
          {WINDOWS.map((value) => (
            <option key={value} value={value}>
              آخر {value} يوماً
            </option>
          ))}
        </select>
      </label>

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
          <dl className="track-facts">
            <div>
              <dt>طلبات أُبلغ أصحابها</dt>
              <dd>{data.notifiedCount}</dd>
            </div>
            <div>
              <dt>متوسط مدة الإبلاغ</dt>
              <dd>{formatMinutes(data.avgMinutes)}</dd>
            </div>
            <div>
              <dt>90% أُبلغوا خلال</dt>
              <dd>{formatMinutes(data.p90Minutes)}</dd>
            </div>
            <div>
              <dt>أطول مدة</dt>
              <dd>{formatMinutes(data.maxMinutes)}</dd>
            </div>
          </dl>

          <h3 className="section-title">
            بانتظار الإبلاغ ({outstanding.count}، منها {outstanding.late} متأخرة)
          </h3>
          {outstanding.oldest.length === 0 ? (
            <p className="state">كل العملاء أُبلغوا.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">
                  طلبات مكتملة بانتظار إبلاغ العميل، الأقدم أولاً
                </caption>
                <thead>
                  <tr>
                    <th scope="col">الطلب</th>
                    <th scope="col">الموظف</th>
                    <th scope="col">اكتمل</th>
                    <th scope="col">الانتظار</th>
                    <th scope="col">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {outstanding.oldest.map((row) => (
                    <tr key={row.ticketId} className={row.late ? 'ticket-list__late' : undefined}>
                      <td>
                        {row.publicCode}
                        <br />
                        <span className="muted">
                          {row.serviceName} · {row.branchName}
                        </span>
                      </td>
                      <td>{row.employeeName ?? '—'}</td>
                      <td>{formatDateTime(row.completedAt)}</td>
                      <td>
                        {formatMinutes(row.waitingMinutes)}
                        {row.late && <strong className="late-tag"> متأخر</strong>}
                      </td>
                      <td>
                        {contacts[row.ticketId] ? (
                          <Contact contact={contacts[row.ticketId]} />
                        ) : (
                          <button
                            type="button"
                            className="btn btn--small btn--ghost"
                            disabled={busy !== null}
                            aria-label={`عرض بيانات التواصل للطلب ${row.publicCode}`}
                            onClick={() => showContact(row.ticketId)}
                          >
                            بيانات التواصل
                          </button>
                        )}
                        {confirming === row.ticketId ? (
                          <>
                            <p role="alert">هل أُرسلت الرسالة للعميل فعلاً؟</p>
                            <button
                              type="button"
                              className="btn btn--small"
                              disabled={busy !== null}
                              onClick={() => markNotified(row)}
                            >
                              نعم، تم الإرسال
                            </button>
                            <button
                              type="button"
                              className="btn btn--small btn--ghost"
                              disabled={busy !== null}
                              onClick={() => setConfirming(null)}
                            >
                              رجوع
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn--small"
                            disabled={busy !== null}
                            aria-label={`تسجيل إبلاغ العميل للطلب ${row.publicCode}`}
                            onClick={() => setConfirming(row.ticketId)}
                          >
                            تم إبلاغ العميل
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {outstanding.count > outstanding.oldest.length && (
            <p className="muted">
              يظهر أقدم {outstanding.oldest.length} طلباً من {outstanding.count}.
            </p>
          )}
        </>
      )}

      <EmailProblems />
    </section>
  );
}
