import { useState } from 'react';
import { useAuth } from '../../auth/AuthContext.jsx';
import { CustomRange } from '../../components/dashboard/CustomRange.jsx';
import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import { DashboardErrorState } from '../../components/dashboard/DashboardStates.jsx';
import { PeriodSelect } from '../../components/dashboard/PeriodSelect.jsx';
import { Icon } from '../../components/Icon.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { usePolling } from '../../hooks/usePolling.js';
import {
  formatTime,
  formatToday,
  PERIODS,
  periodLabel,
  periodQuery,
  sameSelection,
} from '../../lib/statistics.js';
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
// "أحمد سمير" -> "أحمد": a greeting uses the first name only.
const firstName = (fullName) => fullName.trim().split(/\s+/)[0];

export function AdminOverviewPage() {
  usePageTitle('نظرة عامة');
  const { staff } = useAuth();
  // { key: '30d' } for a preset, { key: 'custom', from, to } for a custom range (ADR-047).
  const [selection, setSelection] = useState({ key: '30d' });
  const period = selection.key;
  const q = periodQuery(selection);
  const [granularity, setGranularity] = useState('day');
  const [sort, setSort] = useState({ key: 'completed', order: 'desc' });

  const overview = usePolling(`/admin/statistics/overview?${q}`, STATS_POLL_MS);
  const trends = usePolling(
    `/admin/statistics/trends?${q}&granularity=${granularity}`,
    STATS_POLL_MS,
  );
  const breakdowns = usePolling(`/admin/statistics/breakdowns?${q}`, STATS_POLL_MS);
  const employees = usePolling(
    `/admin/statistics/employees?${q}&sort=${sort.key}&order=${sort.order}`,
    STATS_POLL_MS,
  );
  const board = usePolling('/admin/availability', LIVE_POLL_MS);
  const notifications = usePolling('/admin/reports/notifications?days=7', STATS_POLL_MS);

  const current =
    overview.data && sameSelection(overview.data.period, selection) ? overview.data : null;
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
        subtitle={`مرحباً ${firstName(staff.fullName)}، إليك ملخص أداء الشركة.`}
        name={staff.fullName}
        meta={[
          { icon: 'calendar', text: formatToday() },
          { icon: 'layers', text: `الفترة: ${periodLabel(period, current?.period)}` },
          lastUpdate ? { icon: 'clock', text: `آخر تحديث: ${formatTime(lastUpdate)}` } : null,
        ]}
      >
        <PeriodSelect
          label="فترة التقرير"
          options={PERIODS}
          value={period}
          onChange={(key) => setSelection({ key })}
        />
        <CustomRange
          value={selection.key === 'custom' ? selection : null}
          onApply={(range) => setSelection({ key: 'custom', ...range })}
        />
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
