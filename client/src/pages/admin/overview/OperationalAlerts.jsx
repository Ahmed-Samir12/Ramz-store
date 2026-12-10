import { Link } from 'react-router';
import { Icon } from '../../../components/Icon.jsx';
import { formatSar } from '../../../lib/format.js';
import { formatCount } from '../../../lib/statistics.js';

// Things that need a person now (T7.3), each from an existing, reliable source and linked to the page that fixes it:
//   - paid tickets waiting for an employee, and those waiting > 15 minutes: GET /admin/availability (ADR-032);
//   - failed and pending refunds, failed customer emails: GET /admin/statistics/overview (refunds / email_outbox);
//   - customers not told about a completed ticket after 30 minutes: GET /admin/reports/notifications (T5.3).
// Nothing is computed here that the server did not already decide. Failed emails have no admin page yet: the alert
// says so instead of linking to nowhere.
export function buildAlerts({ board, overview, notifications }) {
  const alerts = [];
  const branches = board?.branches ?? [];
  const waiting = branches.reduce((n, b) => n + b.waiting, 0);
  const waitingLong = branches.reduce((n, b) => n + b.waitingLong, 0);

  if (waitingLong > 0) {
    const where = branches
      .filter((b) => b.waitingLong > 0)
      .map((b) => `${b.nameAr}: ${b.waitingLong} طلب`)
      .join('، ');
    alerts.push({
      id: 'waiting-long',
      tone: 'danger',
      text: `يوجد ${formatCount(waitingLong)} طلب مدفوع ينتظر الإسناد منذ أكثر من 15 دقيقة (${where}).`,
      to: '/admin/availability',
      action: 'فتح لوحة حضور الموظفين',
    });
  } else if (waiting > 0) {
    alerts.push({
      id: 'waiting',
      tone: 'warning',
      text: `${formatCount(waiting)} طلب مدفوع بانتظار إسناده إلى موظف.`,
      to: '/admin/availability',
      action: 'فتح لوحة حضور الموظفين',
    });
  }
  if (overview?.refundsQueue.failed > 0) {
    alerts.push({
      id: 'refunds-failed',
      tone: 'danger',
      text: `${formatCount(overview.refundsQueue.failed)} استرداد فشل ويحتاج إلى إعادة المحاولة أو المتابعة.`,
      to: '/admin/refunds',
      action: 'فتح الاستردادات',
    });
  }
  if (overview?.refundsQueue.pending > 0) {
    alerts.push({
      id: 'refunds-pending',
      tone: 'info',
      text: `${formatCount(overview.refundsQueue.pending)} استرداد قيد المعالجة بقيمة ${formatSar(overview.refundsQueue.pendingHalalas)}.`,
      to: '/admin/refunds',
      action: 'فتح الاستردادات',
    });
  }
  if (notifications?.outstanding.late > 0) {
    alerts.push({
      id: 'notify-late',
      tone: 'warning',
      text: `${formatCount(notifications.outstanding.late)} عميل لم يُبلَّغ باكتمال طلبه بعد مرور ${notifications.lateAfterMinutes} دقيقة.`,
      to: '/admin/notifications',
      action: 'فتح إبلاغ العملاء',
    });
  }
  if (overview?.failedEmails > 0) {
    alerts.push({
      id: 'emails-failed',
      tone: 'warning',
      text: `${formatCount(overview.failedEmails)} رسالة بريد للعملاء فشل إرسالها نهائياً. راجع سجل الخادم (لا توجد صفحة إدارة لها بعد).`,
    });
  }
  return alerts;
}

const ICON = { danger: 'alert', warning: 'clock', info: 'refund' };

// The severity in words, not only in colour (WCAG 1.4.1).
const SEVERITY = { danger: 'عاجل', warning: 'تنبيه', info: 'للعلم' };

export function OperationalAlerts({ board, overview, notifications, ready }) {
  const alerts = buildAlerts({ board, overview, notifications });
  return (
    <section aria-labelledby="alerts-title" className="dash-section">
      <div className="dash-section__head">
        <h2 id="alerts-title" className="dash-section__title">
          تنبيهات تشغيلية
        </h2>
        {alerts.length > 0 && <span className="ops-alerts__count">{alerts.length}</span>}
      </div>
      {alerts.length === 0 ? (
        ready && (
          <p className="dash-ok">
            <Icon name="check" size={20} />
            لا توجد تنبيهات تشغيلية الآن.
          </p>
        )
      ) : (
        <ul className="ops-alerts">
          {alerts.map((alert) => (
            <li key={alert.id} className={`ops-alert ops-alert--${alert.tone}`}>
              <span className="ops-alert__icon">
                <Icon name={ICON[alert.tone]} size={18} />
              </span>
              <p>
                <span className="ops-alert__severity">{SEVERITY[alert.tone]}</span>
                {alert.text}
              </p>
              {alert.to && (
                <Link to={alert.to} className="ops-alert__link">
                  {alert.action}
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
