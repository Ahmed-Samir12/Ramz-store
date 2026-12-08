import { useState } from 'react';
import { useAuth } from '../../auth/AuthContext.jsx';
import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import { DashboardErrorState } from '../../components/dashboard/DashboardStates.jsx';
import { PeriodSelect } from '../../components/dashboard/PeriodSelect.jsx';
import { Icon } from '../../components/Icon.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { usePolling } from '../../hooks/usePolling.js';
import { formatTime, formatToday, PERIODS, periodLabel } from '../../lib/statistics.js';
import { EmployeePerformanceTable } from './overview/EmployeePerformanceTable.jsx';
import { KpiGrid } from './overview/KpiGrid.jsx';
import { LiveAvailabilityPanel } from './overview/LiveAvailabilityPanel.jsx';
import { OperationalAlerts } from './overview/OperationalAlerts.jsx';
import { OverviewCharts } from './overview/OverviewCharts.jsx';

// Historical statistics change slowly and cost aggregates: every 5 minutes (and on demand). The live board keeps the
// 30-second refresh it had before M7. usePolling never overlaps requests, pauses in hidden tabs and keeps the last
// good answer when a refresh fails.
const STATS_POLL_MS = 5 * 60_000;
const LIVE_POLL_MS = 30_000;

// The admin dashboard (M7, T7.3 + T7.4, ADR-045): the whole operation on one screen. Every number comes from the
// server; definitions in docs/plans/m7-statistics-plan.md.
export function AdminOverviewPage() {
  usePageTitle('نظرة عامة');
  const { staff } = useAuth();
  const [period, setPeriod] = useState('30d');
  const [granularity, setGranularity] = useState('day');
  const [sort, setSort] = useState({ key: 'completed', order: 'desc' });

  const overview = usePolling(`/admin/statistics/overview?period=${period}`, STATS_POLL_MS);
  const trends = usePolling(
    `/admin/statistics/trends?period=${period}&granularity=${granularity}`,
    STATS_POLL_MS,
  );
  const breakdowns = usePolling(`/admin/statistics/breakdowns?period=${period}`, STATS_POLL_MS);
  const employees = usePolling(
    `/admin/statistics/employees?period=${period}&sort=${sort.key}&order=${sort.order}`,
    STATS_POLL_MS,
  );
  const board = usePolling('/admin/availability', LIVE_POLL_MS);
  const notifications = usePolling('/admin/reports/notifications?days=7', STATS_POLL_MS);

  const current = overview.data && overview.data.period.key === period ? overview.data : null;
  const lastUpdate = overview.data ? new Date(overview.data.open.asOf) : null;

  function refreshAll() {
    for (const source of [overview, trends, breakdowns, employees, board, notifications])
      source.reload();
  }

  return (
    <>
      <DashboardHeader
        title="نظرة عامة"
        titleId="admin-overview-title"
        subtitle={`مرحباً ${staff.fullName}، هذا ملخص عمل المكتبة.`}
        meta={[
          formatToday(),
          `الفترة: ${periodLabel(period)}`,
          lastUpdate ? `آخر تحديث: ${formatTime(lastUpdate)}` : null,
        ]}
      >
        <PeriodSelect label="فترة التقرير" options={PERIODS} value={period} onChange={setPeriod} />
        <button type="button" className="btn btn--ghost btn--small" onClick={refreshAll}>
          <Icon name="refresh" size={18} />
          تحديث
        </button>
      </DashboardHeader>

      <OperationalAlerts
        board={board.data}
        overview={overview.data}
        notifications={notifications.data}
        ready={Boolean(board.data && overview.data)}
      />

      <section aria-labelledby="kpi-title" className="dash-section">
        <h2 id="kpi-title" className="sr-only">
          المؤشرات الرئيسية
        </h2>
        {overview.error && (
          <DashboardErrorState
            error={overview.error}
            stale={Boolean(overview.data)}
            onRetry={overview.reload}
          />
        )}
        <KpiGrid overview={current} loading={!current && !overview.error} />
      </section>

      <div className="dash-columns">
        <LiveAvailabilityPanel board={board} />
      </div>

      <OverviewCharts
        overview={current}
        period={period}
        trends={trends}
        breakdowns={breakdowns}
        granularity={granularity}
        onGranularity={setGranularity}
      />

      <EmployeePerformanceTable
        result={employees}
        board={board.data}
        sort={sort}
        onSort={setSort}
      />
    </>
  );
}
