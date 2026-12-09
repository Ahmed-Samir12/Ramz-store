// The alert rules (T8.3, ADR-054). Pure functions over one snapshot (alert.checks.js), so every threshold is tested
// without a database or a clock. Each rule is explained, with what to do, in docs/alerts.md under its name.
// A rule returns nothing when its data is not available here (for example no backup file configured): its state is
// then left as it was.
import { staleAfterMs } from './jobs.js';

export const SEVERITY = Object.freeze({
  critical: { label: 'CRITICAL', remindMs: 60 * 60 * 1000 }, // repeated every hour while it lasts
  warning: { label: 'WARNING', remindMs: 6 * 60 * 60 * 1000 }, // every 6 hours
});

export const THRESHOLDS = Object.freeze({
  paidWaitingMinutes: 15,
  unpaidStuckHours: 2, // unpaid tickets expire after 30 minutes; still there after 2 hours means expiry is not working
  emailBacklogMinutes: 30,
  dbConnectionsShare: 0.8,
  diskFreeWarnShare: 0.15,
  diskFreeCriticalShare: 0.05,
  backupMaxAgeHours: 3, // backups run hourly: two missed in a row
  certWarnDays: 14,
  certCriticalDays: 3,
  serverErrors5Min: 10,
  webhookRejected15Min: 5,
  p95SlowMs: 2000,
});

const result = (rule, severity, firing, value, summary) => ({
  rule,
  severity,
  firing,
  value,
  summary,
});
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function jobRules(s) {
  const out = [];
  for (const job of s.jobs) {
    const limit = staleAfterMs(job.everyMs);
    const last = job.row?.lastSuccessAt ? s.now - job.row.lastSuccessAt.getTime() : null;
    // A job that never succeeded is stale only once the app has been up long enough for it to have run.
    const stale = last === null ? s.uptimeMs > limit : last > limit;
    const minutes = last === null ? null : Math.floor(last / 60000);
    out.push(
      result(
        `job_stale:${job.name}`,
        job.critical ? 'critical' : 'warning',
        stale,
        minutes === null ? 'never' : `${minutes} min`,
        minutes === null
          ? `job ${job.name} has not succeeded since the app started`
          : `job ${job.name} last succeeded ${minutes} minutes ago`,
      ),
    );
    const row = job.row;
    const failing = Boolean(
      row?.lastErrorAt && (!row.lastSuccessAt || row.lastErrorAt > row.lastSuccessAt),
    );
    out.push(
      result(
        `job_failing:${job.name}`,
        'warning',
        failing,
        row?.lastErrorCode ?? null,
        `job ${job.name}: the last run failed (${row?.lastErrorCode ?? 'no code'})`,
      ),
    );
  }
  return out;
}

function databaseRules(s) {
  const d = s.db;
  const out = [
    result(
      'refund_failed',
      'critical',
      d.refundFailed > 0,
      d.refundFailed,
      `${plural(d.refundFailed, 'ticket is', 'tickets are')} REFUND_FAILED: money owed to customers`,
    ),
    result(
      'money_problem',
      'critical',
      d.moneyProblems > 0,
      d.moneyProblems,
      `${plural(d.moneyProblems, 'payment', 'payments')} in 24 h could not pay their ticket (wrong amount, ` +
        'cancelled or duplicate): refunds were queued; check they succeed',
    ),
    result(
      'unpaid_stuck',
      'critical',
      d.unpaidStuck > 0,
      d.unpaidStuck,
      `${plural(d.unpaidStuck, 'ticket has', 'tickets have')} been UNPAID for over ` +
        `${THRESHOLDS.unpaidStuckHours} hours: expiry is not cancelling them (possibly money taken but not matched)`,
    ),
    result(
      'paid_waiting',
      'warning',
      d.paidWaiting > 0,
      d.paidWaiting,
      `${plural(d.paidWaiting, 'paid ticket has', 'paid tickets have')} waited over ` +
        `${THRESHOLDS.paidWaitingMinutes} minutes for an employee`,
    ),
    result(
      'db_connections',
      'warning',
      d.connections > d.maxConnections * THRESHOLDS.dbConnectionsShare,
      `${d.connections}/${d.maxConnections}`,
      `the database has ${d.connections} of ${d.maxConnections} connections in use`,
    ),
  ];
  if (s.emailEnabled) {
    out.push(
      result(
        'email_failed',
        'warning',
        d.emailFailed > 0,
        d.emailFailed,
        `${plural(d.emailFailed, 'customer email', 'customer emails')} failed for good in 24 h`,
      ),
    );
    const backlogMin =
      d.emailOldestDueSeconds === null ? 0 : Math.floor(d.emailOldestDueSeconds / 60);
    out.push(
      result(
        'email_backlog',
        'warning',
        backlogMin > THRESHOLDS.emailBacklogMinutes,
        `${backlogMin} min`,
        `the oldest unsent customer email has waited ${backlogMin} minutes`,
      ),
    );
  }
  return out;
}

function trafficRules(s) {
  const r = s.requests;
  return [
    result(
      'server_errors',
      'warning',
      r.serverErrors >= THRESHOLDS.serverErrors5Min,
      r.serverErrors,
      `${r.serverErrors} answers with status 5xx in 5 minutes (of ${r.count})`,
    ),
    result(
      'slow_requests',
      'warning',
      r.p95Ms !== null && r.p95Ms > THRESHOLDS.p95SlowMs,
      r.p95Ms === null ? null : `${r.p95Ms} ms`,
      `95% of requests took up to ${r.p95Ms} ms in 5 minutes (limit ${THRESHOLDS.p95SlowMs} ms)`,
    ),
    result(
      'webhook_rejected',
      'warning',
      s.webhookRejected >= THRESHOLDS.webhookRejected15Min,
      s.webhookRejected,
      `${s.webhookRejected} Moyasar webhooks refused (wrong secret token) in 15 minutes`,
    ),
  ];
}

function hostRules(s) {
  const out = [];
  if (s.backup) {
    const hours = s.backup.ageSeconds === null ? null : Math.floor(s.backup.ageSeconds / 3600);
    out.push(
      result(
        'backup_stale',
        'critical',
        hours === null || s.backup.ageSeconds > THRESHOLDS.backupMaxAgeHours * 3600,
        hours === null ? 'none' : `${hours} h`,
        hours === null
          ? 'no successful backup recorded on this server'
          : `the last successful backup is ${hours} hours old`,
      ),
    );
  }
  if (s.disk) {
    const share = s.disk.freeBytes / s.disk.totalBytes;
    const percent = Math.floor(share * 100);
    const severity = share < THRESHOLDS.diskFreeCriticalShare ? 'critical' : 'warning';
    out.push(
      result(
        'disk_low',
        severity,
        share < THRESHOLDS.diskFreeWarnShare,
        `${percent}%`,
        `only ${percent}% of the server disk is free`,
      ),
    );
  }
  if (s.cert) {
    if (s.cert.error) {
      out.push(
        result(
          'certificate',
          'warning',
          true,
          'unreadable',
          'the TLS certificate could not be read from Nginx',
        ),
      );
    } else {
      const days = Math.floor(s.cert.daysLeft);
      out.push(
        result(
          'certificate',
          days < THRESHOLDS.certCriticalDays ? 'critical' : 'warning',
          days < THRESHOLDS.certWarnDays,
          `${days} days`,
          `the TLS certificate expires in ${days} days (renewal should happen at 30)`,
        ),
      );
    }
  }
  return out;
}

export function evaluateRules(snapshot) {
  return [
    ...jobRules(snapshot),
    ...databaseRules(snapshot),
    ...trafficRules(snapshot),
    ...hostRules(snapshot),
  ];
}
