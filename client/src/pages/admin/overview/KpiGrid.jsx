import { StatCard } from '../../../components/dashboard/StatCard.jsx';
import { formatSar } from '../../../lib/format.js';
import { formatCount, periodLabel } from '../../../lib/statistics.js';

// The seven headline numbers of the admin dashboard (T7.3). Definitions (docs/plans/m7-statistics-plan.md):
// tickets = paid in the period; completed / timed out = by when it happened; open = right now; money = PAID payments
// and SUCCEEDED refunds only. Each period card is compared with the previous period of the same length when that
// comparison is honest (StatCard).
export function KpiGrid({ overview, loading }) {
  const k = overview?.kpis;
  const p = overview?.previous;
  const period = overview ? periodLabel(overview.period.key, overview.period) : '';
  const compare = (key, higherIsBetter = true) =>
    k && p ? { current: k[key], previous: p[key], higherIsBetter } : undefined;

  return (
    <>
      <div className="kpi-grid kpi-grid--four">
        <StatCard
          label="إجمالي التذاكر"
          icon="ticket"
          loading={loading}
          value={k && formatCount(k.tickets)}
          hint={`المدفوعة خلال ${period}`}
          compare={compare('tickets')}
        />
        <StatCard
          label="الطلبات المكتملة"
          icon="check"
          tone="success"
          loading={loading}
          value={k && formatCount(k.completed)}
          hint={period}
          compare={compare('completed')}
        />
        <StatCard
          label="الطلبات المفتوحة"
          icon="clock"
          tone="info"
          loading={loading}
          value={overview && formatCount(overview.open.total)}
          hint={
            overview &&
            `الآن: ${formatCount(overview.open.unassigned)} بانتظار الإسناد، ${formatCount(overview.open.inProgress)} قيد التنفيذ`
          }
        />
        <StatCard
          label="الطلبات منتهية المهلة"
          icon="alert"
          tone="danger"
          loading={loading}
          value={k && formatCount(k.timedOut)}
          hint={period}
          compare={compare('timedOut', false)}
        />
      </div>
      <div className="kpi-strip" role="group" aria-label="المبالغ">
        <StatCard
          variant="strip"
          label="إجمالي الإيرادات المحصلة"
          icon="money"
          tone="success"
          loading={loading}
          value={k && formatSar(k.collectedHalalas)}
          hint="المدفوعات الناجحة فقط"
          compare={compare('collectedHalalas')}
        />
        <StatCard
          variant="strip"
          label="المبالغ المستردة"
          icon="refund"
          tone="warning"
          loading={loading}
          value={k && formatSar(k.refundedHalalas)}
          hint="الاستردادات الناجحة فقط"
          compare={compare('refundedHalalas', false)}
        />
        <StatCard
          variant="strip"
          label="صافي المبالغ المحصلة"
          icon="wallet"
          tone="primary"
          loading={loading}
          value={k && formatSar(k.netHalalas)}
          hint="المحصل ناقص المسترد"
          compare={compare('netHalalas')}
        />
      </div>
    </>
  );
}
