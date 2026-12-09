import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { jobFailed, jobStarted, jobSucceeded } from '../../src/jobs/heartbeat.js';
import { startJob } from '../../src/jobs/runner.js';
import { databaseCounters, jobRows } from '../../src/modules/monitoring/alert.checks.js';
import { runAlertCheck } from '../../src/modules/monitoring/alert.service.js';
import { expectedJobs } from '../../src/modules/monitoring/jobs.js';
import { resetDb } from '../helpers/db.js';
import { useFakeClock } from '../helpers/fake-clock.js';

// T8.3 on real Postgres: the counters query, heartbeats, and the send-once / remind / resolve logic in alert_state.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');

const cfg = {
  baseUrl: 'https://ramz.example',
  email: { enabled: false },
  moyasar: { enabled: true },
  alerts: { telegram: null, emailTo: null, heartbeatUrl: 'https://hc.example/ping/x' },
};
const healthy = () => ({
  now: Date.now(),
  uptimeMs: 1000,
  jobs: [],
  db: {
    refundFailed: 0,
    paidWaiting: 0,
    unpaidStuck: 0,
    moneyProblems: 0,
    emailFailed: 0,
    emailOldestDueSeconds: null,
    connections: 1,
    maxConnections: 60,
  },
  emailEnabled: false,
  requests: { count: 0, serverErrors: 0, p95Ms: null },
  webhookRejected: 0,
  backup: null,
  disk: null,
  cert: null,
});
const withRefundFailed = () => ({ ...healthy(), db: { ...healthy().db, refundFailed: 2 } });

function check(
  snapshot,
  send = vi.fn(async () => ({ delivered: true, failures: [] })),
  ping = vi.fn(),
) {
  return {
    send,
    ping,
    run: () => runAlertCheck({ cfg, gather: async () => snapshot, send, ping }),
  };
}

integrationDescribe('alerts (integration)', () => {
  beforeEach(resetDb);

  it('the counters query runs on the real schema', async () => {
    expect(await databaseCounters()).toMatchObject({
      refundFailed: 0,
      paidWaiting: 0,
      unpaidStuck: 0,
      moneyProblems: 0,
      emailFailed: 0,
      emailOldestDueSeconds: null,
    });
    const c = await databaseCounters();
    expect(c.connections).toBeGreaterThan(0);
    expect(c.maxConnections).toBeGreaterThan(c.connections);
  });

  it('heartbeats record start, success with duration, and failure with a code only', async () => {
    await jobStarted('t');
    await jobSucceeded('t', 12.6);
    await jobFailed('t', Object.assign(new Error('customer ali@example.com'), { code: 'P2010' }));
    const [row] = await prisma.$queryRaw`SELECT * FROM job_runs WHERE name = 't'`;
    expect(row).toMatchObject({ last_duration_ms: 13, last_error_code: 'P2010' });
    expect(row.last_started_at).toBeInstanceOf(Date);
    expect(row.last_success_at).toBeInstanceOf(Date);
    expect(JSON.stringify(row)).not.toContain('example.com');
    expect((await jobRows()).get('t').lastErrorCode).toBe('P2010');
  });

  it('the job runner writes heartbeats around a real run', async () => {
    const clock = useFakeClock();
    try {
      const stop = startJob({ name: 'runner-int', everyMs: 1000, run: async () => {} });
      await clock.advance(1000);
      await stop();
    } finally {
      clock.restore();
    }
    const row = (await jobRows()).get('runner-int');
    expect(row?.lastSuccessAt).toBeInstanceOf(Date);
  });

  it('announces once, stays quiet while it lasts, resolves once, and pings the dead-man switch', async () => {
    const first = check(withRefundFailed());
    expect((await first.run()).sent).toBe(1);
    expect(first.send.mock.calls[0][0].subject).toBe('[Ramz CRITICAL] refund_failed');
    expect(first.ping).toHaveBeenCalledWith('https://hc.example/ping/x');

    const again = check(withRefundFailed());
    expect((await again.run()).sent).toBe(0); // within the reminder hour
    expect(again.send).not.toHaveBeenCalled();

    const fixed = check(healthy());
    await fixed.run();
    expect(fixed.send).toHaveBeenCalledTimes(1);
    expect(fixed.send.mock.calls[0][0].subject).toBe('[Ramz RESOLVED] refund_failed');

    const quiet = check(healthy());
    await quiet.run();
    expect(quiet.send).not.toHaveBeenCalled();
  });

  it('repeats a critical alert after an hour', async () => {
    await check(withRefundFailed()).run();
    await prisma.$executeRaw`UPDATE alert_state SET last_notified_at = now() - interval '61 minutes'`;
    const later = check(withRefundFailed());
    expect((await later.run()).sent).toBe(1);
  });

  it('two app instances checking at the same moment send one message', async () => {
    const a = check(withRefundFailed());
    const b = check(withRefundFailed());
    await Promise.all([a.run(), b.run()]);
    expect(a.send.mock.calls.length + b.send.mock.calls.length).toBe(1);
  });

  it('a message no channel accepted is tried again at the next check', async () => {
    const failing = check(
      withRefundFailed(),
      vi.fn(async () => ({ delivered: false, failures: [new Error('x')] })),
    );
    await failing.run();
    const retry = check(withRefundFailed());
    expect((await retry.run()).sent).toBe(1);
  });

  it('a check that throws does not ping the dead-man switch', async () => {
    const ping = vi.fn();
    await expect(
      runAlertCheck({
        cfg,
        gather: async () => {
          throw new Error('db down');
        },
        ping,
      }),
    ).rejects.toThrow('db down');
    expect(ping).not.toHaveBeenCalled();
  });

  it('the expected-jobs list matches every startJob() in the source', () => {
    const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.job.js'))
      .map((e) => path.join(e.parentPath, e.name));
    const names = files
      .flatMap((f) =>
        [...readFileSync(f, 'utf8').matchAll(/name:\s*'([a-z-]+)'/g)].map((m) => m[1]),
      )
      .filter((n) => n !== 'alert-check'); // watched from outside (dead-man switch)
    const all = expectedJobs({ moyasar: { enabled: true }, email: { enabled: true } }).map(
      (j) => j.name,
    );
    expect(names.sort()).toEqual(all.sort());
  });
});
