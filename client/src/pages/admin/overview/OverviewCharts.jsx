import {
  DonutChart,
  GroupedBarChart,
  HorizontalBarChart,
  preloadCharts,
  TrendChart,
} from '../../../components/charts/lazy.js';
import { ChartCard } from '../../../components/dashboard/ChartCard.jsx';
import {
  DashboardErrorState,
  DashboardSkeleton,
} from '../../../components/dashboard/DashboardStates.jsx';
import { PeriodSelect } from '../../../components/dashboard/PeriodSelect.jsx';
import { formatSar } from '../../../lib/format.js';
import {
  bucketLabel,
  formatCount,
  formatRiyalsCompact,
  GRANULARITIES,
  periodLabel,
  STATUS_TONE,
  statusLabel,
} from '../../../lib/statistics.js';

// The page always shows charts: fetch their chunk now, while the statistics load, instead of after (ADR-063).
preloadCharts();

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

function TicketTrend({ period, trends, granularity, onGranularity }) {
  const { data, error, reload } = trends;
  const fresh = data && data.period.key === period && data.granularity === granularity;
  const label = (start) => bucketLabel(start, granularity);
  const picker = (
    <PeriodSelect
      label="تجميع الرسم البياني"
      options={GRANULARITIES}
      value={granularity}
      onChange={onGranularity}
    />
  );

  if (!fresh) {
    return (
      <>
        {error && <DashboardErrorState error={error} onRetry={reload} />}
        {!error && <DashboardSkeleton label="جارٍ تحميل الاتجاهات…" />}
      </>
    );
  }

  const { buckets } = data;
  const tickets = sum(buckets, 'tickets');
  const collected = sum(buckets, 'collectedHalalas');
  const refunded = sum(buckets, 'refundedHalalas');
  return (
    <div className="chart-grid">
      {error && <DashboardErrorState error={error} stale onRetry={reload} />}
      <ChartCard
        className="chart-card--wide"
        title="حركة الطلبات"
        actions={picker}
        summary={`${formatCount(tickets)} طلباً مدفوعاً، ${formatCount(sum(buckets, 'completed'))} مكتملاً و${formatCount(sum(buckets, 'timedOut'))} منتهي المهلة خلال ${periodLabel(period, data.period)}.`}
        empty={tickets === 0 && sum(buckets, 'completed') === 0 && sum(buckets, 'timedOut') === 0}
        table={{
          columns: ['الفترة', 'المدفوعة', 'المكتملة', 'منتهية المهلة'],
          rows: buckets.map((b) => [label(b.start), b.tickets, b.completed, b.timedOut]),
        }}
      >
        <TrendChart
          data={buckets}
          xKey="start"
          xFormatter={label}
          series={[
            { key: 'tickets', label: 'المدفوعة', color: 'primary' },
            { key: 'completed', label: 'المكتملة', color: 'success' },
            { key: 'timedOut', label: 'منتهية المهلة', color: 'danger' },
          ]}
        />
        <ul className="chart-legend">
          <li>
            <span className="dot dot--primary" /> المدفوعة
          </li>
          <li>
            <span className="dot dot--success" /> المكتملة
          </li>
          <li>
            <span className="dot dot--danger" /> منتهية المهلة
          </li>
        </ul>
      </ChartCard>

      <ChartCard
        className="chart-card--wide"
        title="الإيرادات والاستردادات"
        summary={`حُصّل ${formatSar(collected)} واسترد ${formatSar(refunded)} خلال ${periodLabel(period, data.period)}. الاستردادات المعلقة أو الفاشلة غير محسوبة.`}
        empty={collected === 0 && refunded === 0}
        table={{
          columns: ['الفترة', 'المحصل', 'المسترد', 'الصافي'],
          rows: buckets.map((b) => [
            label(b.start),
            formatSar(b.collectedHalalas),
            formatSar(b.refundedHalalas),
            formatSar(b.collectedHalalas - b.refundedHalalas),
          ]),
        }}
      >
        <GroupedBarChart
          data={buckets}
          xKey="start"
          xFormatter={label}
          valueFormatter={formatRiyalsCompact}
          series={[
            { key: 'collectedHalalas', label: 'المحصل', color: 'success' },
            { key: 'refundedHalalas', label: 'المسترد', color: 'danger' },
          ]}
        />
        <ul className="chart-legend">
          <li>
            <span className="dot dot--success" /> المحصل
          </li>
          <li>
            <span className="dot dot--danger" /> المسترد
          </li>
        </ul>
      </ChartCard>
    </div>
  );
}

function StatusDistribution({ overview }) {
  const rows = overview.byStatus;
  const total = sum(rows, 'count');
  const data = rows.map((r) => ({
    name: statusLabel(r.status),
    value: r.count,
    color: STATUS_TONE[r.status] ?? 'muted',
  }));
  const top = [...rows].sort((a, b) => b.count - a.count)[0];
  return (
    <ChartCard
      title="توزيع الطلبات حسب الحالة"
      summary={
        total === 0
          ? undefined
          : `${formatCount(total)} طلباً مدفوعاً في ${periodLabel(overview.period.key, overview.period)}، أكثرها «${statusLabel(top.status)}» (${formatCount(top.count)}). الحالة هي الحالة الحالية لكل طلب.`
      }
      empty={total === 0}
      table={{
        columns: ['الحالة', 'العدد'],
        rows: rows.map((r) => [statusLabel(r.status), formatCount(r.count)]),
      }}
    >
      <DonutChart data={data} centerLabel={formatCount(total)} valueFormatter={formatCount} />
      <ul className="chart-legend chart-legend--wrap">
        {rows
          .filter((r) => r.count > 0)
          .map((r) => (
            <li key={r.status}>
              <span className={`dot dot--${STATUS_TONE[r.status] ?? 'muted'}`} />
              {statusLabel(r.status)} ({formatCount(r.count)})
            </li>
          ))}
      </ul>
    </ChartCard>
  );
}

function Breakdowns({ period, breakdowns }) {
  const { data, error, reload } = breakdowns;
  const fresh = data && data.period.key === period;
  if (!fresh) {
    return error ? (
      <DashboardErrorState error={error} onRetry={reload} />
    ) : (
      <DashboardSkeleton label="جارٍ تحميل التصنيفات والفروع…" />
    );
  }
  const categories = data.byCategory;
  const branches = data.byBranch;
  return (
    <>
      {error && <DashboardErrorState error={error} stale onRetry={reload} />}
      <ChartCard
        title="الطلبات حسب التصنيف"
        summary={
          sum(categories, 'tickets') === 0
            ? undefined
            : `أعلى تصنيف: ${categories[0].nameAr} (${formatCount(categories[0].tickets)}). يُحسب كل طلب في التصنيف الحالي لخدمته.`
        }
        empty={sum(categories, 'tickets') === 0}
        table={{
          columns: ['التصنيف', 'الطلبات'],
          rows: categories.map((c) => [c.nameAr, formatCount(c.tickets)]),
        }}
      >
        <HorizontalBarChart
          data={categories.map((c) => ({ name: c.nameAr, value: c.tickets }))}
          valueFormatter={formatCount}
          label="الطلبات"
        />
      </ChartCard>
      <ChartCard
        title="الطلبات حسب الفرع"
        summary={
          sum(branches, 'tickets') === 0
            ? undefined
            : `أكثر الفروع طلبات: ${branches[0].nameAr} (${formatCount(branches[0].tickets)}).`
        }
        empty={sum(branches, 'tickets') === 0 && sum(branches, 'completed') === 0}
        table={{
          columns: ['الفرع', 'المدفوعة', 'المكتملة', 'منتهية المهلة', 'المحصل'],
          rows: branches.map((b) => [
            b.nameAr,
            formatCount(b.tickets),
            formatCount(b.completed),
            formatCount(b.timedOut),
            formatSar(b.collectedHalalas),
          ]),
        }}
      >
        <HorizontalBarChart
          data={branches.map((b) => ({ name: b.nameAr, value: b.tickets }))}
          color="indigo"
          valueFormatter={formatCount}
          label="الطلبات"
        />
      </ChartCard>
    </>
  );
}

// All the charts of the admin dashboard (T7.3). The page owns the requests (one refresh button reloads them all);
// each block shows its own loading and error state, so one slow or failed query never blanks the others.
export function OverviewCharts({
  overview,
  period,
  trends,
  breakdowns,
  granularity,
  onGranularity,
}) {
  return (
    <section aria-labelledby="charts-title" className="dash-section">
      <h2 id="charts-title" className="dash-section__title">
        التحليلات
      </h2>
      <TicketTrend
        period={period}
        trends={trends}
        granularity={granularity}
        onGranularity={onGranularity}
      />
      <div className="chart-grid chart-grid--three">
        {overview ? (
          <StatusDistribution overview={overview} />
        ) : (
          <DashboardSkeleton label="جارٍ تحميل توزيع الحالات…" />
        )}
        <Breakdowns period={period} breakdowns={breakdowns} />
      </div>
    </section>
  );
}
