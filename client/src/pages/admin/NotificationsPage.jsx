import { useState } from 'react';
import { api } from '../../api/http.js';
import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import { DateRangeFields } from '../../components/dashboard/DateRangeFields.jsx';
import { SelectField } from '../../components/dashboard/SelectField.jsx';
import { StatCard } from '../../components/dashboard/StatCard.jsx';
import { Icon } from '../../components/Icon.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formMessage } from '../../lib/apiErrors.js';
import { formatDateTime } from '../../lib/format.js';
import { formatMinutes } from '../../lib/notifications.js';
import { safeWhatsAppUrl } from '../../lib/staffTicket.js';
import { formatCount, rangeDayFormat } from '../../lib/statistics.js';

// The reporting windows. Presets are ?days= (unchanged since T5.3); 'custom' is ?from=&to= (ADR-062), at most
// REPORT_MAX_DAYS (server notification.policy.js) long.
const MAX_CUSTOM_DAYS = 90;
const PERIOD_OPTIONS = [
  { value: '7', label: 'آخر 7 أيام' },
  { value: '30', label: 'آخر 30 يوماً' },
  { value: '90', label: 'آخر 90 يوماً' },
  { value: 'custom', label: 'فترة مخصصة' },
];

// 'YYYY-MM-DD' (a Riyadh calendar day) read at noon UTC, so no timezone can move it to another day.
const dayText = (day) => rangeDayFormat.format(new Date(`${day}T12:00:00Z`));
const reportQuery = (applied) =>
  applied.from ? `from=${applied.from}&to=${applied.to}` : `days=${applied.days}`;
const periodText = (applied) =>
  applied.from
    ? `من ${dayText(applied.from)} إلى ${dayText(applied.to)}`
    : PERIOD_OPTIONS.find((o) => o.value === String(applied.days))?.label;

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
  // `choice` is what the select shows; `applied` is what was asked of the server. Choosing 'custom' changes nothing
  // until a valid range is applied, so the figures on screen always match the period written in the header.
  const [choice, setChoice] = useState('30');
  const [applied, setApplied] = useState({ days: 30 });
  const { data, error, loading, reload } = useApi(
    `/admin/reports/notifications?${reportQuery(applied)}`,
  );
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
    <section aria-labelledby="notifications-title" className="notify-page">
      <DashboardHeader
        title="إبلاغ العملاء"
        titleId="notifications-title"
        subtitle="المدة بين إكمال الطلب وإبلاغ العميل عبر واتساب، والطلبات المكتملة التي لم يُبلَّغ أصحابها بعد."
        meta={[{ icon: 'calendar', text: `الفترة: ${periodText(applied)}` }]}
      >
        <div className="filter-bar">
          <SelectField
            label="الفترة"
            value={choice}
            options={PERIOD_OPTIONS}
            onChange={(value) => {
              setChoice(value);
              if (value !== 'custom') setApplied({ days: Number(value) });
            }}
          />
          {choice === 'custom' && (
            <DateRangeFields
              value={applied.from ? applied : null}
              maxDays={MAX_CUSTOM_DAYS}
              onApply={(range) => setApplied(range)}
            />
          )}
          <button
            type="button"
            className="btn btn--ghost btn--small filter-bar__refresh"
            onClick={reload}
            disabled={loading}
          >
            <Icon name="refresh" size={18} />
            تحديث
          </button>
        </div>
      </DashboardHeader>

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
          <div className="kpi-grid kpi-grid--four notify-kpis">
            <StatCard
              label="طلبات أُبلغ أصحابها"
              icon="check"
              tone="success"
              value={formatCount(data.notifiedCount)}
            />
            <StatCard
              label="متوسط مدة الإبلاغ"
              icon="clock"
              tone="info"
              value={formatMinutes(data.avgMinutes)}
            />
            <StatCard
              label="90% أُبلغوا خلال"
              icon="layers"
              value={formatMinutes(data.p90Minutes)}
            />
            <StatCard
              label="أطول مدة"
              icon="alert"
              tone="warning"
              value={formatMinutes(data.maxMinutes)}
            />
          </div>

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
    </section>
  );
}
