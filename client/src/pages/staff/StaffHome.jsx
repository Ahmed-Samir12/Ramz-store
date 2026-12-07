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

// The employee's dashboard (T4.6): the status card, the open tickets with a countdown, and the ones completed in the
// last day (so the customer can still be notified, ADR-012). The list is read-only: every action is on the ticket page.
export function StaffHome() {
  usePageTitle('لوحتي');
  const { presence, error, busy, setPref } = useOutletContext();
  const { data, error: listError } = usePolling('/staff/tickets', POLL_MS);

  const open = data?.tickets.filter((ticket) => isOpen(ticket.status)) ?? [];
  const completed = data?.tickets.filter((ticket) => ticket.status === 'COMPLETED') ?? [];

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

      {completed.length > 0 && (
        <section aria-labelledby="done-title">
          <h2 id="done-title" className="section-title">
            اكتملت خلال آخر 24 ساعة
          </h2>
          <p className="muted">افتح الطلب لإبلاغ العميل عبر واتساب.</p>
          <ul className="ticket-list">
            {completed.map((ticket) => (
              <li key={ticket.publicCode}>
                <Link to={`/staff/tickets/${ticket.publicCode}`}>{ticket.publicCode}</Link>
                {' · '}
                {ticket.serviceName}
                {' · '}
                <span className="muted">{formatDateTime(ticket.completedAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
