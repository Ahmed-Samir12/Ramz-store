import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import {
  DashboardErrorState,
  DashboardSkeleton,
} from '../../components/dashboard/DashboardStates.jsx';
import { StatCard } from '../../components/dashboard/StatCard.jsx';
import { Icon } from '../../components/Icon.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { usePolling } from '../../hooks/usePolling.js';
import { BOARD_STATUSES, boardStatus, formatAgo, loadPercent } from '../../lib/availability.js';
import { formatCount, formatTime } from '../../lib/statistics.js';

// Unchanged since ADR-032: one GET /admin/availability every 15 seconds through usePolling (no overlap, paused in a
// hidden tab, last good answer kept on a failed refresh). Every status and count is the server's; this page only adds
// the per-branch counts up for the totals (ADR-062 is presentation only).
const POLL_MS = 15_000;

const total = (counts) => BOARD_STATUSES.reduce((n, { status }) => n + (counts?.[status] ?? 0), 0);

function StatusPill({ status }) {
  const info = boardStatus(status);
  return (
    <span className={`status-pill status-pill--${info.accent}`}>
      <span className="status-pill__dot" aria-hidden="true" />
      {info.label}
    </span>
  );
}

// "1 / 3 طلبات" with a thin bar under it. The bar is decoration (aria-hidden): the text carries the numbers.
function Workload({ open, capacity }) {
  const percent = loadPercent(open, capacity);
  const level = percent >= 100 ? 'full' : percent > 0 ? 'some' : 'none';
  return (
    <div className="workload">
      <span className="workload__text">
        {formatCount(open)} / {formatCount(capacity)} طلبات
      </span>
      <span className={`workload__bar workload__bar--${level}`} aria-hidden="true">
        <span style={{ inlineSize: `${percent}%` }} />
      </span>
    </div>
  );
}

function BranchStats({ branch }) {
  const items = [
    { key: 'total', label: 'الموظفون', value: total(branch.counts), accent: 'primary' },
    ...BOARD_STATUSES.map(({ status, label, accent }) => ({
      key: status,
      label,
      value: branch.counts?.[status] ?? 0,
      accent,
    })),
    {
      key: 'waiting',
      label: 'بانتظار الإسناد',
      value: branch.waiting,
      accent: branch.waitingLong > 0 ? 'danger' : 'primary',
    },
  ];
  return (
    <ul className="branch-stats" aria-label={`ملخص ${branch.nameAr}`}>
      {items.map((item) => (
        <li
          key={item.key}
          className={`branch-stat branch-stat--${item.accent}${item.value === 0 ? ' branch-stat--zero' : ''}`}
        >
          <span className="branch-stat__value">{formatCount(item.value)}</span>
          <span className="branch-stat__label">{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

function Branch({ branch }) {
  const headingId = `branch-${branch.id}`;
  return (
    <section aria-labelledby={headingId} className="branch-board">
      <div className="branch-board__head">
        <span className="branch-board__icon" aria-hidden="true">
          <Icon name="building" size={20} />
        </span>
        <h2 id={headingId} className="branch-board__title">
          {branch.nameAr}
        </h2>
      </div>

      {branch.waitingLong > 0 && (
        <p className="alert" role="alert">
          {branch.waitingLong} طلب مدفوع بانتظار موظف منذ أكثر من 15 دقيقة.
        </p>
      )}

      <BranchStats branch={branch} />

      {branch.employees.length === 0 ? (
        <p className="branch-board__empty">
          <Icon name="users" size={18} />
          لا يوجد موظفون في هذا الفرع حالياً.
        </p>
      ) : (
        <div className="table-wrap attendance-table-wrap">
          <table className="table attendance-table">
            <caption className="sr-only">موظفو {branch.nameAr}</caption>
            <thead>
              <tr>
                <th scope="col">الموظف</th>
                <th scope="col">حالة الحضور</th>
                <th scope="col">الطلبات المفتوحة</th>
                <th scope="col">الحد الأقصى للسعة</th>
                <th scope="col">آخر ظهور</th>
              </tr>
            </thead>
            <tbody>
              {branch.employees.map((employee) => (
                <tr key={employee.id}>
                  <td data-label="الموظف">
                    <span className="person">
                      <span className="person__avatar" aria-hidden="true">
                        {employee.fullName.trim().charAt(0)}
                      </span>
                      <span className="person__name">{employee.fullName}</span>
                    </span>
                  </td>
                  <td data-label="حالة الحضور">
                    <StatusPill status={employee.status} />
                  </td>
                  <td data-label="الطلبات المفتوحة">
                    <Workload open={employee.openTickets} capacity={employee.capacity} />
                  </td>
                  <td data-label="الحد الأقصى للسعة">{formatCount(employee.capacity)}</td>
                  <td data-label="آخر ظهور" className="attendance-table__seen">
                    {formatAgo(employee.lastSeenAgoSeconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function AvailabilityPage() {
  usePageTitle('حضور الموظفين');
  const { data, error, updatedAt, fetching, reload } = usePolling('/admin/availability', POLL_MS);
  const branches = data?.branches ?? [];
  const counts = Object.fromEntries(
    BOARD_STATUSES.map(({ status }) => [
      status,
      branches.reduce((n, b) => n + (b.counts?.[status] ?? 0), 0),
    ]),
  );

  return (
    <>
      <DashboardHeader
        title="حضور الموظفين"
        titleId="availability-title"
        subtitle="متابعة حضور الموظفين وحالة التوفر والطلبات الحالية."
        meta={[
          { icon: 'refresh', text: 'تحديث تلقائي كل 15 ثانية' },
          updatedAt ? { icon: 'clock', text: `آخر تحديث: ${formatTime(updatedAt)}` } : null,
        ]}
      >
        {/* Not a live region on purpose: it changes every 15 seconds. A failed refresh is announced by the alert. */}
        <span className={`live-dot${error ? ' live-dot--stale' : ''}`}>
          <span className="live-dot__mark" aria-hidden="true" />
          {fetching && data ? 'جارٍ التحديث…' : error && data ? 'البيانات قديمة' : 'مباشر'}
        </span>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          onClick={reload}
          disabled={fetching}
        >
          <Icon name="refresh" size={18} />
          تحديث
        </button>
      </DashboardHeader>

      {error && <DashboardErrorState error={error} stale={Boolean(data)} onRetry={reload} />}
      {!data && !error && <DashboardSkeleton label="جارٍ تحميل الحضور…" />}

      {data && (
        <>
          <section aria-label="ملخص الحضور في كل الفروع" className="attendance-kpis">
            <StatCard
              label="إجمالي الموظفين"
              icon="users"
              value={formatCount(total(counts))}
              hint={`عدد الفروع: ${formatCount(branches.length)}`}
            />
            {BOARD_STATUSES.map(({ status, label, hint, accent, icon }) => (
              <StatCard
                key={status}
                label={label}
                icon={icon}
                tone={accent}
                value={formatCount(counts[status])}
                hint={hint}
              />
            ))}
          </section>

          {branches.map((branch) => (
            <Branch key={branch.id} branch={branch} />
          ))}
        </>
      )}
    </>
  );
}
