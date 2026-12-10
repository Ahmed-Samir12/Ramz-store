// Gathers everything the alert rules look at, once a minute (T8.3, ADR-054). One SQL round trip for the business
// counters (all indexed), one for the job heartbeats; the host checks read what compose mounts read-only.
import { readFile, statfs } from 'node:fs/promises';
import tls from 'node:tls';
import { config } from '../../config.js';
import { prisma } from '../../database/prisma.js';
import { expectedJobs } from './jobs.js';
import { THRESHOLDS } from './alert.rules.js';
import { countEvents, requestStats } from './signals.js';

export async function databaseCounters(db = prisma) {
  const [row] = await db.$queryRaw`
    SELECT
      (SELECT count(*)::int FROM tickets WHERE status = 'REFUND_FAILED') AS "refundFailed",
      (SELECT count(*)::int FROM tickets
         WHERE status = 'PAID_UNASSIGNED'
           AND paid_at < now() - make_interval(mins => ${THRESHOLDS.paidWaitingMinutes})) AS "paidWaiting",
      (SELECT count(*)::int FROM tickets
         WHERE status = 'UNPAID'
           AND created_at < now() - make_interval(hours => ${THRESHOLDS.unpaidStuckHours})) AS "unpaidStuck",
      (SELECT count(*)::int FROM ticket_events
         WHERE type IN ('payment_mismatch', 'payment_after_cancel', 'payment_duplicate')
           AND created_at > now() - interval '24 hours') AS "moneyProblems",
      (SELECT count(*)::int FROM email_outbox
         WHERE status = 'FAILED' AND created_at > now() - interval '24 hours') AS "emailFailed",
      (SELECT extract(epoch FROM now() - min(next_attempt_at))::int FROM email_outbox
         WHERE status = 'PENDING' AND next_attempt_at < now()) AS "emailOldestDueSeconds",
      (SELECT count(*)::int FROM pg_stat_activity) AS "connections",
      current_setting('max_connections')::int AS "maxConnections"`;
  return row;
}

export async function jobRows(db = prisma) {
  const rows = await db.$queryRaw`
    SELECT name, last_success_at AS "lastSuccessAt", last_error_at AS "lastErrorAt",
           last_error_code AS "lastErrorCode"
    FROM job_runs`;
  return new Map(rows.map((r) => [r.name, r]));
}

// The backup container writes "<time> <file> <size>" after every successful backup (deploy/backup/backup.sh).
export async function backupAge(file, now = Date.now()) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { ageSeconds: null };
    throw err;
  }
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\s/.exec(text);
  if (!match) return { ageSeconds: null };
  const [, y, mo, d, h, mi, s] = match;
  const at = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  return { ageSeconds: Math.max(0, Math.floor((now - at) / 1000)) };
}

export async function diskSpace(path) {
  const s = await statfs(path);
  return { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
}

// Reads the certificate Nginx serves for our domain. Only the expiry date is used: the connection is not trusted for
// anything else, so it does not verify the chain (staging and CI use self-signed certificates).
export function certificateDaysLeft(host, servername, now = Date.now(), timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port: 443, servername, rejectUnauthorized: false }, () => {
      const validTo = Date.parse(socket.getPeerCertificate()?.valid_to ?? '');
      socket.end();
      if (Number.isNaN(validTo)) reject(new Error('no certificate'));
      else resolve((validTo - now) / 86_400_000);
    });
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('timeout')));
    socket.on('error', reject);
  });
}

// The certificate changes at most every few weeks: read it once an hour, not every minute.
let certCache = { at: 0, value: null };
async function certificate(cfg, now) {
  if (now - certCache.at < 60 * 60 * 1000 && certCache.value) return certCache.value;
  let value;
  try {
    value = {
      daysLeft: await certificateDaysLeft(cfg.alerts.tlsHost, new URL(cfg.baseUrl).hostname, now),
    };
  } catch {
    value = { error: true };
  }
  certCache = { at: now, value };
  return value;
}
export function resetCertificateCache() {
  certCache = { at: 0, value: null };
}

export async function gatherSnapshot({
  db = prisma,
  cfg = config,
  now = Date.now(),
  uptimeMs,
} = {}) {
  const [counters, rows] = await Promise.all([databaseCounters(db), jobRows(db)]);
  const a = cfg.alerts;
  return {
    now,
    uptimeMs: uptimeMs ?? process.uptime() * 1000,
    jobs: expectedJobs(cfg).map((job) => ({ ...job, row: rows.get(job.name) ?? null })),
    db: counters,
    emailEnabled: cfg.email.enabled,
    requests: requestStats(5 * 60 * 1000, now),
    webhookRejected: countEvents('webhook_rejected', 15 * 60 * 1000, now),
    backup: a.backupStatusFile ? await backupAge(a.backupStatusFile, now) : null,
    disk: a.diskPath ? await diskSpace(a.diskPath) : null,
    cert: a.tlsHost ? await certificate(cfg, now) : null,
  };
}
