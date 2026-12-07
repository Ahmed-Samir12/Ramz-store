import { Link, useOutletContext } from 'react-router';
import { Countdown } from '../../components/Countdown.jsx';
import { StatusCard } from '../../components/StatusCard.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { usePolling } from '../../hooks/usePolling.js';
import { formMessage } from '../../lib/apiErrors.js';
import { formatDateTime } from '../../lib/format.js';
import { isOpen, staffStatus } from '../../lib/staffTicket.js';

const POLL_MS = 30_000;

function TicketCard({ ticket, serverNow }) {
  const info = staffStatus(ticket.status);
  return (
    <article className="card ticket-card">
      <h3>
        <Link to={`/staff/tickets/${ticket.publicCode}`}>{ticket.publicCode}</Link>
      </h3>
      <p>{ticket.serviceName}</p>
      <p>
        <span className={`presence presence--${info.tone}`}>{info.label}</span>
      </p>
      {isOpen(ticket.status) && (
        <p className="muted">
          الوقت المتبقي: <Countdown dueAt={ticket.dueAt} serverNow={serverNow} />
        </p>
      )}
    </article>
  );
}

// The employee's dashboard (T4.6, T5.3): the status card, the open tickets with a countdown, the completed tickets whose
// customer was not notified yet (oldest first, red after 30 minutes: the server decides `notifyLate`), and the ones
// notified in the last day. The list is read-only: every action is on the ticket page.
export function StaffHome() {
  usePageTitle('لوحتي');
  const { presence, error, busy, setPref } = useOutletContext();
  const { data, error: listError } = usePolling('/staff/tickets', POLL_MS);

  const open = data?.tickets.filter((ticket) => isOpen(ticket.status)) ?? [];
  const done = data?.tickets.filter((ticket) => ticket.status === 'COMPLETED') ?? [];
  const waiting = done.filter((ticket) => !ticket.notifiedAt); // the server sends them oldest first
  const notified = done.filter((ticket) => ticket.notifiedAt);

  return (
    <>
      <StatusCard presence={presence} busy={busy} error={error} onChange={setPref} />

      <section aria-labelledby="open-title">
        <h2 id="open-title" className="section-title">
          طلباتي المفتوحة
        </h2>
        {!data && !listError && (
          <p className="state" role="status">
            جارٍ التحميل…
          </p>
        )}
        {listError && (
          <p className="alert" role="alert">
            {data ? 'تعذّر تحديث القائمة، البيانات المعروضة قديمة. ' : ''}
            {formMessage(listError)}
          </p>
        )}
        {data && open.length === 0 && (
          <p className="state">لا توجد طلبات مفتوحة الآن. ستظهر هنا فور إسناد طلب إليك.</p>
        )}
        <div className="ticket-grid">
          {open.map((ticket) => (
            <TicketCard key={ticket.publicCode} ticket={ticket} serverNow={data.serverNow} />
          ))}
        </div>
      </section>

      {waiting.length > 0 && (
        <section aria-labelledby="waiting-title" className="notify-reminders">
          <h2 id="waiting-title" className="section-title">
            بانتظار إبلاغ العميل ({waiting.length})
          </h2>
          <p className="muted">افتح الطلب وأبلغ العميل عبر واتساب، ثم أكّد الإبلاغ.</p>
          <ul className="ticket-list">
            {waiting.map((ticket) => (
              <li
                key={ticket.publicCode}
                className={ticket.notifyLate ? 'ticket-list__late' : undefined}
              >
                <Link to={`/staff/tickets/${ticket.publicCode}`}>{ticket.publicCode}</Link>
                {' · '}
                {ticket.serviceName}
                {' · '}
                <span className="muted">اكتمل {formatDateTime(ticket.completedAt)}</span>
                {ticket.notifyLate && <strong className="late-tag"> متأخر</strong>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {notified.length > 0 && (
        <section aria-labelledby="done-title">
          <h2 id="done-title" className="section-title">
            أُبلغ العميل خلال آخر 24 ساعة
          </h2>
          <ul className="ticket-list">
            {notified.map((ticket) => (
              <li key={ticket.publicCode}>
                <Link to={`/staff/tickets/${ticket.publicCode}`}>{ticket.publicCode}</Link>
                {' · '}
                {ticket.serviceName}
                {' · '}
                <span className="muted">أُبلغ {formatDateTime(ticket.notifiedAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
