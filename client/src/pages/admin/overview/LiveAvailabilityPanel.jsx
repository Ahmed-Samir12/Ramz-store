import { Link } from 'react-router';
import {
  DashboardErrorState,
  DashboardSkeleton,
} from '../../../components/dashboard/DashboardStates.jsx';
import { PRESENCE_STATUS } from '../../../lib/availability.js';
import { formatCount } from '../../../lib/statistics.js';

const ORDER = ['idle', 'busy', 'at_capacity', 'away', 'offline'];

// The live board in short (T7.4), from the EXISTING GET /admin/availability (ADR-032): the server computes every status
// and count, this only adds them up across branches. Refreshed every 30 seconds, on its own, apart from the slower
// historical statistics. The full board stays at /admin/availability.
export function LiveAvailabilityPanel({ board }) {
  const { data, error, reload } = board;
  const branches = data?.branches ?? [];
  const counts = Object.fromEntries(
    ORDER.map((status) => [status, branches.reduce((n, b) => n + (b.counts?.[status] ?? 0), 0)]),
  );
  const openTickets = branches.reduce(
    (n, b) => n + b.employees.reduce((m, e) => m + e.openTickets, 0),
    0,
  );
  const waiting = branches.reduce((n, b) => n + b.waiting, 0);
  const waitingLong = branches.reduce((n, b) => n + b.waitingLong, 0);

  return (
    <section aria-labelledby="live-title" className="dash-section live-panel">
      <div className="dash-section__head">
        <h2 id="live-title" className="dash-section__title">
          الحضور الآن
        </h2>
        <Link to="/admin/availability" className="dash-link">
          لوحة الحضور الكاملة
        </Link>
      </div>
      {error && <DashboardErrorState error={error} stale={Boolean(data)} onRetry={reload} />}
      {!data && !error && <DashboardSkeleton size="sm" label="جارٍ تحميل الحضور…" />}
      {data && (
        <>
          <ul className="live-counts" aria-label="الموظفون حسب الحالة">
            {ORDER.map((status) => (
              <li key={status} className={`live-count live-count--${PRESENCE_STATUS[status].tone}`}>
                <span className="live-count__value">{formatCount(counts[status])}</span>
                <span className="live-count__label">{PRESENCE_STATUS[status].label}</span>
              </li>
            ))}
          </ul>
          <dl className="live-facts">
            <div>
              <dt>الطلبات المفتوحة لدى الموظفين</dt>
              <dd>{formatCount(openTickets)}</dd>
            </div>
            <div>
              <dt>بانتظار موظف</dt>
              <dd>{formatCount(waiting)}</dd>
            </div>
            <div>
              <dt>تجاوزت 15 دقيقة</dt>
              <dd className={waitingLong > 0 ? 'live-facts__bad' : undefined}>
                {formatCount(waitingLong)}
              </dd>
            </div>
          </dl>
          {branches.length > 0 && (
            <div className="table-wrap">
              <table className="table table--dense">
                <caption className="sr-only">طابور الانتظار في كل فرع</caption>
                <thead>
                  <tr>
                    <th scope="col">الفرع</th>
                    <th scope="col">بانتظار موظف</th>
                    <th scope="col">تجاوزت 15 دقيقة</th>
                    <th scope="col">متاح</th>
                  </tr>
                </thead>
                <tbody>
                  {branches.map((b) => (
                    <tr key={b.id}>
                      <th scope="row">{b.nameAr}</th>
                      <td>{formatCount(b.waiting)}</td>
                      <td className={b.waitingLong > 0 ? 'cell--bad' : undefined}>
                        {formatCount(b.waitingLong)}
                      </td>
                      <td>{formatCount(b.counts?.idle ?? 0)}</td>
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
