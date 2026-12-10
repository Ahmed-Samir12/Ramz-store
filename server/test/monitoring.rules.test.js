import { describe, expect, it } from 'vitest';
import { evaluateRules, THRESHOLDS } from '../src/modules/monitoring/alert.rules.js';
import { staleAfterMs } from '../src/modules/monitoring/jobs.js';

// T8.3: every rule on both sides of its threshold. Pure: no database, no clock.
const NOW = Date.parse('2026-12-09T12:00:00Z');
const MIN = 60 * 1000;
const ago = (ms) => new Date(NOW - ms);

function snapshot(over = {}) {
  return {
    now: NOW,
    uptimeMs: 24 * 60 * MIN,
    jobs: [],
    db: {
      refundFailed: 0,
      paidWaiting: 0,
      unpaidStuck: 0,
      moneyProblems: 0,
      emailFailed: 0,
      emailOldestDueSeconds: null,
      connections: 5,
      maxConnections: 60,
    },
    emailEnabled: true,
    requests: { count: 100, serverErrors: 0, p95Ms: 120 },
    webhookRejected: 0,
    backup: null,
    disk: null,
    cert: null,
    ...over,
  };
}
const firing = (s) =>
  evaluateRules(s)
    .filter((r) => r.firing)
    .map((r) => r.rule);
const rule = (s, name) => evaluateRules(s).find((r) => r.rule === name);

describe('alert rules', () => {
  it('a healthy snapshot fires nothing', () => {
    expect(firing(snapshot())).toEqual([]);
  });

  describe('jobs', () => {
    const job = (row, over = {}) => ({
      name: 'refund-worker',
      everyMs: MIN,
      critical: true,
      row,
      ...over,
    });
    const limit = staleAfterMs(MIN); // 7 minutes

    it('a job is stale after 2 intervals plus 5 minutes without success', () => {
      expect(firing(snapshot({ jobs: [job({ lastSuccessAt: ago(limit - 1000) })] }))).toEqual([]);
      const r = rule(
        snapshot({ jobs: [job({ lastSuccessAt: ago(limit + 1000) })] }),
        'job_stale:refund-worker',
      );
      expect(r).toMatchObject({ firing: true, severity: 'critical', value: '7 min' });
    });

    it('a job that never ran is stale only once the app has been up long enough', () => {
      expect(
        rule(snapshot({ uptimeMs: limit - 1, jobs: [job(null)] }), 'job_stale:refund-worker')
          .firing,
      ).toBe(false);
      expect(
        rule(snapshot({ uptimeMs: limit + 1, jobs: [job(null)] }), 'job_stale:refund-worker')
          .firing,
      ).toBe(true);
    });

    it('non-money jobs are warnings', () => {
      const r = rule(
        snapshot({ jobs: [job(null, { name: 'data-retention', critical: false })] }),
        'job_stale:data-retention',
      );
      expect(r.severity).toBe('warning');
    });

    it('the last run failing fires job_failing until a later success', () => {
      const failed = job({
        lastSuccessAt: ago(5 * MIN),
        lastErrorAt: ago(MIN),
        lastErrorCode: 'P1001',
      });
      expect(rule(snapshot({ jobs: [failed] }), 'job_failing:refund-worker')).toMatchObject({
        firing: true,
        value: 'P1001',
      });
      const recovered = job({
        lastSuccessAt: ago(10 * 1000),
        lastErrorAt: ago(MIN),
        lastErrorCode: 'P1001',
      });
      expect(rule(snapshot({ jobs: [recovered] }), 'job_failing:refund-worker').firing).toBe(false);
    });
  });

  describe('money and tickets', () => {
    const db = (over) => ({ ...snapshot().db, ...over });
    it.each([
      ['refund_failed', { refundFailed: 1 }, 'critical'],
      ['money_problem', { moneyProblems: 2 }, 'critical'],
      ['unpaid_stuck', { unpaidStuck: 1 }, 'critical'],
      ['paid_waiting', { paidWaiting: 3 }, 'warning'],
      ['email_failed', { emailFailed: 1 }, 'warning'],
    ])('%s fires on any count above zero', (name, over, severity) => {
      expect(rule(snapshot({ db: db(over) }), name)).toMatchObject({ firing: true, severity });
    });

    it('db_connections above 80% of max_connections', () => {
      expect(rule(snapshot({ db: db({ connections: 48 }) }), 'db_connections').firing).toBe(false);
      expect(rule(snapshot({ db: db({ connections: 49 }) }), 'db_connections').firing).toBe(true);
    });

    it('email_backlog after 30 minutes; email rules only when email is on', () => {
      expect(
        rule(snapshot({ db: db({ emailOldestDueSeconds: 30 * 60 }) }), 'email_backlog').firing,
      ).toBe(false);
      expect(
        rule(snapshot({ db: db({ emailOldestDueSeconds: 31 * 60 }) }), 'email_backlog').firing,
      ).toBe(true);
      const off = snapshot({ emailEnabled: false, db: db({ emailFailed: 9 }) });
      expect(rule(off, 'email_failed')).toBeUndefined();
    });
  });

  describe('traffic', () => {
    it('server_errors from 10 answers 5xx in 5 minutes', () => {
      const at = (n) =>
        rule(snapshot({ requests: { count: 50, serverErrors: n, p95Ms: 100 } }), 'server_errors');
      expect(at(THRESHOLDS.serverErrors5Min - 1).firing).toBe(false);
      expect(at(THRESHOLDS.serverErrors5Min).firing).toBe(true);
    });

    it('slow_requests above 2 s p95, never with too few requests', () => {
      const at = (p95Ms) =>
        rule(snapshot({ requests: { count: 50, serverErrors: 0, p95Ms } }), 'slow_requests');
      expect(at(2000).firing).toBe(false);
      expect(at(2001).firing).toBe(true);
      expect(at(null).firing).toBe(false);
    });

    it('webhook_rejected from 5 refused webhooks in 15 minutes', () => {
      expect(rule(snapshot({ webhookRejected: 4 }), 'webhook_rejected').firing).toBe(false);
      expect(rule(snapshot({ webhookRejected: 5 }), 'webhook_rejected').firing).toBe(true);
    });
  });

  describe('host', () => {
    it('backup_stale over 3 hours, or when no backup was ever recorded', () => {
      expect(rule(snapshot({ backup: { ageSeconds: 3 * 3600 } }), 'backup_stale').firing).toBe(
        false,
      );
      expect(
        rule(snapshot({ backup: { ageSeconds: 3 * 3600 + 1 } }), 'backup_stale'),
      ).toMatchObject({
        firing: true,
        severity: 'critical',
      });
      expect(rule(snapshot({ backup: { ageSeconds: null } }), 'backup_stale').value).toBe('none');
    });

    it('disk_low below 15% free, critical below 5%', () => {
      const at = (free) =>
        rule(snapshot({ disk: { freeBytes: free, totalBytes: 100 } }), 'disk_low');
      expect(at(15).firing).toBe(false);
      expect(at(14)).toMatchObject({ firing: true, severity: 'warning' });
      expect(at(4)).toMatchObject({ firing: true, severity: 'critical' });
    });

    it('certificate under 14 days, critical under 3, and when it cannot be read', () => {
      const at = (daysLeft) => rule(snapshot({ cert: { daysLeft } }), 'certificate');
      expect(at(14.5).firing).toBe(false);
      expect(at(13.9)).toMatchObject({ firing: true, severity: 'warning' });
      expect(at(2.5)).toMatchObject({ firing: true, severity: 'critical' });
      expect(rule(snapshot({ cert: { error: true } }), 'certificate').firing).toBe(true);
    });

    it('host rules are skipped when the data is not available (development)', () => {
      const names = evaluateRules(snapshot()).map((r) => r.rule);
      expect(names).not.toContain('backup_stale');
      expect(names).not.toContain('disk_low');
      expect(names).not.toContain('certificate');
    });
  });
});
