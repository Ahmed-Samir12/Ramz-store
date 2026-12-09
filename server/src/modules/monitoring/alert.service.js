// The alert check (T8.3, ADR-054), once a minute: gather a snapshot, run the rules, send what changed.
// - A firing rule is announced once, then repeated every hour (critical) or 6 hours (warning) while it lasts.
// - A rule that stops firing after it was announced sends one "resolved" message.
// - alert_state is shared by every app instance: a conditional UPDATE ... RETURNING decides which instance sends, so
//   two instances (during a blue/green switch) never send the same message twice.
// - A message that no channel accepted is released and tried again at the next check.
import { config } from '../../config.js';
import { prisma } from '../../database/prisma.js';
import { logger } from '../../shared/logger.js';
import { gatherSnapshot } from './alert.checks.js';
import { deliver, pingHeartbeat } from './alert.notify.js';
import { SEVERITY, evaluateRules } from './alert.rules.js';

const time = (d) => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const site = (cfg) => new URL(cfg.baseUrl).hostname;

export function firingMessage(r, since, cfg = config) {
  const label = SEVERITY[r.severity].label;
  const anchor = r.rule.split(':')[0];
  return {
    subject: `[Ramz ${label}] ${r.rule}`,
    text: [
      `[${label}] ${r.rule} on ${site(cfg)}`,
      r.summary,
      `Firing since ${time(since)}`,
      `What to do: docs/alerts.md, section "${anchor}"`,
    ].join('\n'),
    key: `ramz-alert-${r.rule}-${since.getTime()}-${Date.now()}`,
  };
}

export function resolvedMessage(rule, since, cfg = config) {
  return {
    subject: `[Ramz RESOLVED] ${rule}`,
    text: `[RESOLVED] ${rule} on ${site(cfg)}\nWas firing since ${time(since)}`,
    key: `ramz-alert-${rule}-resolved-${since.getTime()}`,
  };
}

// Records that the rule fires and claims the right to send now. Returns firing_since when this instance must send.
async function claimFiring(db, r) {
  const remindSeconds = SEVERITY[r.severity].remindMs / 1000;
  const value = r.value === null ? null : String(r.value);
  await db.$executeRaw`
    INSERT INTO alert_state (rule, firing_since, last_value, updated_at)
    VALUES (${r.rule}, now(), ${value}, now())
    ON CONFLICT (rule) DO UPDATE
      SET firing_since = coalesce(alert_state.firing_since, now()), last_value = ${value}, updated_at = now()`;
  // Two statements on purpose: parts of one WITH query cannot see each other's changes. Two instances racing here
  // queue on the row lock, and the second one re-checks the condition after the first one's update: one sends.
  const [row] = await db.$queryRaw`
    UPDATE alert_state SET last_notified_at = now()
    WHERE rule = ${r.rule}
      AND (last_notified_at IS NULL OR last_notified_at < firing_since
           OR last_notified_at < now() - make_interval(secs => ${remindSeconds}))
    RETURNING firing_since AS "firingSince"`;
  return row?.firingSince ?? null;
}

async function releaseClaim(db, rule) {
  await db.$executeRaw`UPDATE alert_state SET last_notified_at = NULL WHERE rule = ${rule}`;
}

// Clears a rule that no longer fires. Returns { since, notified } when this instance cleared it.
async function clearFiring(db, rule) {
  const [row] = await db.$queryRaw`
    UPDATE alert_state a SET firing_since = NULL, updated_at = now()
    FROM (SELECT rule, firing_since, last_notified_at FROM alert_state
          WHERE rule = ${rule} AND firing_since IS NOT NULL FOR UPDATE) old
    WHERE a.rule = old.rule
    RETURNING old.firing_since AS "since", (old.last_notified_at >= old.firing_since) AS "notified"`;
  return row ?? null;
}

async function firingRules(db) {
  const rows = await db.$queryRaw`SELECT rule FROM alert_state WHERE firing_since IS NOT NULL`;
  return new Set(rows.map((r) => r.rule));
}

export async function runAlertCheck({
  db = prisma,
  cfg = config,
  gather = () => gatherSnapshot({ db, cfg }),
  send = (message) => deliver(message, cfg),
  ping = pingHeartbeat,
} = {}) {
  const results = evaluateRules(await gather());
  const wasFiring = await firingRules(db);
  let sent = 0;

  for (const r of results) {
    if (r.firing) {
      const since = await claimFiring(db, r);
      if (!since) continue;
      logger.error(
        { event: 'alert', rule: r.rule, severity: r.severity, value: r.value },
        `ALERT ${r.rule}: ${r.summary}`,
      );
      const outcome = await send(firingMessage(r, since, cfg));
      for (const err of outcome.failures)
        logger.warn({ err, rule: r.rule }, 'alert channel failed');
      if (outcome.delivered) sent++;
      else await releaseClaim(db, r.rule);
    } else if (wasFiring.has(r.rule)) {
      const cleared = await clearFiring(db, r.rule);
      if (!cleared) continue;
      logger.info({ event: 'alert_resolved', rule: r.rule }, `alert resolved: ${r.rule}`);
      if (cleared.notified) {
        const outcome = await send(resolvedMessage(r.rule, cleared.since, cfg));
        for (const err of outcome.failures)
          logger.warn({ err, rule: r.rule }, 'alert channel failed');
      }
    }
  }

  // Only after a complete check: a check that throws must look like silence to the outside monitor.
  if (cfg.alerts.heartbeatUrl) {
    try {
      await ping(cfg.alerts.heartbeatUrl);
    } catch (err) {
      logger.warn({ err }, 'dead-man heartbeat not delivered');
    }
  }
  return { results, sent };
}
