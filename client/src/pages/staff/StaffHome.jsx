import { useState } from 'react';
import { useOutletContext } from 'react-router';
import { useAuth } from '../../auth/AuthContext.jsx';
import { preloadCharts, TrendChart } from '../../components/charts/lazy.js';
import { ChartCard } from '../../components/dashboard/ChartCard.jsx';
import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import { DashboardErrorState } from '../../components/dashboard/DashboardStates.jsx';
import { PeriodSelect } from '../../components/dashboard/PeriodSelect.jsx';
import { StatCard } from '../../components/dashboard/StatCard.jsx';
import { StatusCard } from '../../components/StatusCard.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { usePolling } from '../../hooks/usePolling.js';
import { presenceInfo } from '../../lib/availability.js';
import {
  bucketLabel,
  formatCount,
  formatDuration,
  formatToday,
  PERIODS,
  periodLabel,
} from '../../lib/statistics.js';
import { StaffTicketLists } from './StaffTicketLists.jsx';

// The page always shows a chart: fetch its chunk now, while the statistics load, instead of after (ADR-063).
preloadCharts();

// Personal numbers change slowly; the ticket lists below keep their own 30-second refresh.
const STATS_POLL_MS = 5 * 60_000;

// The employee's dashboard (T4.6, T5.3, M7 T7.2). Everything here is the logged-in employee's OWN data: the server
// takes the employee from the session (GET /staff/statistics/*), never from this page. No other employee is shown,
// on purpose (no ranking between colleagues).
export function StaffHome() {
  usePageTitle('لوحتي');
  const { staff } = useAuth();
  const { presence, error, busy, setPref, branchName } = useOutletContext();
  const [period, setPeriod] = useState('30d');

  const overview = usePolling(`/staff/statistics/overview?period=${period}`, STATS_POLL_MS);
  const trends = usePolling(`/staff/statistics/trends?period=${period}`, STATS_POLL_MS);
  const stats = overview.data;
  const loading = !stats || stats.period.key !== period;
  const status = presence ? presenceInfo(presence.status) : null;

  const buckets = trends.data?.period.key === period ? trends.data.buckets : null;
  const totalCompleted = buckets?.reduce((sum, b) => sum + b.completed, 0) ?? 0;
  const bestDay = buckets?.reduce(
    (best, b) => (b.completed > (best?.completed ?? 0) ? b : best),
    null,
  );

  return (
    <>
      <DashboardHeader
        title="لوحة التحكم"
        subtitle={`أهلاً ${staff.fullName}، هذه أرقامك أنت فقط.`}
        name={staff.fullName}
        meta={[
          { icon: 'calendar', text: formatToday() },
          branchName ? { icon: 'building', text: `الفرع: ${branchName}` } : null,
          status ? { icon: 'user', text: `حالتك الآن: ${status.label}` } : null,
        ]}
      >
        <PeriodSelect
          label="فترة الإحصاءات"
          options={PERIODS}
          value={period}
          onChange={setPeriod}
        />
      </DashboardHeader>

      <StatusCard presence={presence} busy={busy} error={error} onChange={setPref} />

      <section aria-labelledby="my-stats-title" className="dash-section">
        <h2 id="my-stats-title" className="sr-only">
          إحصاءاتي
        </h2>
        {overview.error && (
          <DashboardErrorState
            error={overview.error}
            stale={Boolean(stats)}
            onRetry={overview.reload}
          />
        )}
        <div className="kpi-grid kpi-grid--six">
          <StatCard
            label="الطلبات المكتملة"
            icon="check"
            tone="success"
            loading={loading}
            value={stats && formatCount(stats.completed)}
            hint={periodLabel(period)}
          />
          <StatCard
            label="الطلبات المفتوحة"
            icon="ticket"
            loading={loading}
            value={stats && formatCount(stats.open.total)}
            hint="الآن"
          />
          <StatCard
            label="الطلبات قيد التنفيذ"
            icon="play"
            tone="info"
            loading={loading}
            value={stats && formatCount(stats.open.inProgress)}
            hint="الآن"
          />
          <StatCard
            label="الطلبات منتهية المهلة"
            icon="alert"
            tone="danger"
            loading={loading}
            value={stats && formatCount(stats.timedOut)}
            hint={periodLabel(period)}
          />
          <StatCard
            label="متوسط وقت الإنجاز"
            icon="clock"
            tone="neutral"
            loading={loading}
            value={stats && formatDuration(stats.avgProcessingSeconds)}
            hint="من بدء العمل حتى الإنهاء"
          />
          <StatCard
            label="الطلبات بانتظار إبلاغ العميل"
            icon="bell"
            tone="warning"
            loading={loading}
            value={stats && formatCount(stats.awaitingNotification)}
            hint="الآن"
          />
        </div>
      </section>

      {trends.error && !buckets && (
        <DashboardErrorState error={trends.error} onRetry={trends.reload} />
      )}
      {buckets && (
        <ChartCard
          title="طلباتي المكتملة يومياً"
          summary={
            totalCompleted === 0
              ? `لم تُكمل طلبات في ${periodLabel(period)}.`
              : `أكملت ${formatCount(totalCompleted)} طلباً في ${periodLabel(period)}، أكثرها في ${bucketLabel(bestDay.start)} (${formatCount(bestDay.completed)}).`
          }
          empty={totalCompleted === 0}
          emptyText="لا توجد طلبات مكتملة في هذه الفترة بعد."
          table={{
            columns: ['اليوم', 'المكتملة'],
            rows: buckets.map((b) => [bucketLabel(b.start), formatCount(b.completed)]),
          }}
        >
          <TrendChart
            data={buckets}
            xKey="start"
            xFormatter={(start) => bucketLabel(start)}
            series={[{ key: 'completed', label: 'المكتملة', color: 'primary' }]}
          />
        </ChartCard>
      )}

      <StaffTicketLists />
    </>
  );
}
