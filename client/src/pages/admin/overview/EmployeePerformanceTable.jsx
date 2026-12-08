import {
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSkeleton,
} from '../../../components/dashboard/DashboardStates.jsx';
import { Icon } from '../../../components/Icon.jsx';
import { presenceInfo } from '../../../lib/availability.js';
import { downloadCsv, toCsv } from '../../../lib/csv.js';
import {
  formatCount,
  formatDuration,
  formatPercent,
  periodLabel,
  riyadhToday,
} from '../../../lib/statistics.js';

// Sortable columns: the server sorts by one of these whitelisted keys (GET /admin/statistics/employees?sort=&order=).
const COLUMNS = [
  { key: 'fullName', label: 'الموظف' },
  { key: null, label: 'الفرع' },
  { key: null, label: 'الحالة الآن' },
  { key: 'openTickets', label: 'المفتوحة / السعة' },
  { key: 'completed', label: 'المكتملة' },
  { key: 'timedOut', label: 'منتهية المهلة' },
  { key: 'avgProcessingSeconds', label: 'متوسط الإنجاز' },
  { key: 'completionRate', label: 'نسبة الإنجاز' },
];

// T7.4: one row per employee. Finished work is credited to the employee who held the ticket when it completed or timed
// out. Completion rate = completed / (completed + timed out) in the period; "—" when they finished nothing. The live
// status comes from the availability board (the server's computeStatus, ADR-032), joined here by id: never recomputed.
// No email, no customer data.

// CSV export (ADR-047): the rows on screen, as raw numbers a spreadsheet can sum (minutes, percent), built in the
// browser from data the page already has. Names go through csv.js, which neutralises formula injection.
export function performanceCsv(data, live) {
  const minutes = (s) => (s === null ? '' : Math.round(s / 60));
  const percent = (r) => (r === null ? '' : Math.round(r * 1000) / 10);
  return toCsv(
    [
      'الموظف',
      'الفرع',
      'الحساب',
      'الحالة الآن',
      'المفتوحة',
      'السعة',
      'المكتملة',
      'منتهية المهلة',
      'متوسط الإنجاز (دقيقة)',
      'نسبة الإنجاز (%)',
    ],
    data.employees.map((e) => [
      e.fullName,
      e.branchName ?? '',
      e.active ? 'نشط' : 'موقوف',
      live.has(e.id) ? presenceInfo(live.get(e.id)).label : '',
      e.openTickets,
      e.capacity,
      e.completed,
      e.timedOut,
      minutes(e.avgProcessingSeconds),
      percent(e.completionRate),
    ]),
  );
}

export function EmployeePerformanceTable({ result, board, sort, onSort }) {
  const { data, error, reload } = result;
  const fresh = data && data.sort === sort.key && data.order === sort.order;
  const live = new Map(
    (board?.branches ?? []).flatMap((branch) => branch.employees.map((e) => [e.id, e.status])),
  );

  function header(column) {
    if (!column.key)
      return (
        <th key={column.label} scope="col">
          {column.label}
        </th>
      );
    const active = sort.key === column.key;
    const next = active && sort.order === 'desc' ? 'asc' : 'desc';
    return (
      <th
        key={column.key}
        scope="col"
        aria-sort={active ? (sort.order === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        <button
          type="button"
          className="sort-button"
          onClick={() => onSort({ key: column.key, order: next })}
        >
          {column.label}
          <span aria-hidden="true">{active ? (sort.order === 'asc' ? ' ▲' : ' ▼') : ''}</span>
        </button>
      </th>
    );
  }

  return (
    <section aria-labelledby="performance-title" className="dash-section">
      <div className="dash-section__head">
        <h2 id="performance-title" className="dash-section__title">
          أداء الموظفين
        </h2>
        <div className="dash-section__actions">
          {data && <p className="muted">{periodLabel(data.period.key, data.period)}</p>}
          {data && data.employees.length > 0 && (
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() => {
                const from = riyadhToday(new Date(data.period.from));
                const to = riyadhToday(new Date(new Date(data.period.to).getTime() - 1));
                downloadCsv(`employee-performance_${from}_${to}.csv`, performanceCsv(data, live));
              }}
            >
              <Icon name="download" size={18} />
              تصدير CSV
            </button>
          )}
        </div>
      </div>
      <p className="muted dash-section__note">
        نسبة الإنجاز = المكتملة ÷ (المكتملة + منتهية المهلة) خلال الفترة. يُنسب الطلب للموظف الذي
        كان مسنداً إليه عند إنهائه أو انتهاء مهلته. متوسط الإنجاز من بدء العمل حتى الإنهاء.
      </p>
      {error && <DashboardErrorState error={error} stale={Boolean(data)} onRetry={reload} />}
      {!data && !error && <DashboardSkeleton size="sm" label="جارٍ تحميل أداء الموظفين…" />}
      {data && data.employees.length === 0 && <DashboardEmptyState text="لا يوجد موظفون بعد." />}
      {data && data.employees.length > 0 && (
        <div className="table-wrap" aria-busy={!fresh || undefined}>
          <table className="table table--dense">
            <caption className="sr-only">أداء الموظفين، يمكن الترتيب حسب الأعمدة</caption>
            <thead>
              <tr>{COLUMNS.map(header)}</tr>
            </thead>
            <tbody>
              {data.employees.map((e) => {
                const status = live.has(e.id) ? presenceInfo(live.get(e.id)) : null;
                return (
                  <tr key={e.id}>
                    <th scope="row">
                      {e.fullName}
                      {!e.active && <span className="muted"> (موقوف)</span>}
                    </th>
                    <td>{e.branchName ?? '—'}</td>
                    <td>
                      {status ? (
                        <span className={`presence presence--${status.tone}`}>{status.label}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {formatCount(e.openTickets)} / {formatCount(e.capacity)}
                    </td>
                    <td>{formatCount(e.completed)}</td>
                    <td>{formatCount(e.timedOut)}</td>
                    <td>{formatDuration(e.avgProcessingSeconds)}</td>
                    <td>{formatPercent(e.completionRate)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
