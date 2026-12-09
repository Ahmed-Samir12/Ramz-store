# ADR-054: Monitoring: job heartbeats, an in-app alert check, Telegram and email, a dead-man's switch

- **Status:** Accepted, 2026-12-09 (T8.3). Related: ADR-048 (topology), ADR-053 (backups), ADR-042 (job shutdown),
  plan decisions Q5 (no error-tracking service, logs stay on the VPS) and Q6 (Telegram and email).

## Context

Before T8.3 nothing told anyone that something was wrong. The background jobs (expiry, assignment, timeout sweeper,
reconciliation, refunds, emails, retention) logged their errors and carried on, so a refund worker that failed for a
day was visible only to someone reading the logs. There was no record of when a job last worked, no backup or
disk or certificate check, and nothing noticed if the whole server went silent.

The plan offered three designs: Prometheus + Alertmanager + Grafana (+ Loki) on the VPS, a hosted observability
service, or a small in-app evaluator plus an outside uptime monitor. Q5 and Q6 chose no new service and Telegram plus
email.

## Decision

1. **Heartbeats in Postgres.** `job_runs` (one row per job): last start, last success with duration, last failure with
   a short error **code** (never the message: messages can hold customer data). The job runner writes them around
   every run; a heartbeat that cannot be written is logged and never stops the job. Postgres, not Redis: it survives
   a Redis restart and is in the backup.
2. **One alert check a minute, inside the app** (`alert-check` job). It gathers one snapshot and runs pure rule
   functions over it (`alert.rules.js`, every threshold unit-tested):
   - jobs: stale (no success for 2 intervals + 5 min; CRITICAL for money jobs) and failing (last run failed);
   - money and tickets: `refund_failed`, `money_problem` (mismatch / after-cancel / duplicate payment events in 24 h),
     `unpaid_stuck` (UNPAID over 2 h: expiry is not cancelling), `paid_waiting` (over 15 min);
   - emails: `email_failed` (24 h), `email_backlog` (oldest due over 30 min);
   - database: connections over 80% of `max_connections`;
   - traffic, counted in memory by the app: 5xx answers, p95 response time, refused webhooks;
   - host: backup age (from `backups/last-success`), disk free (the backups volume lives on the host disk), the TLS
     certificate's expiry (read from Nginx over the Docker network).
3. **Each rule is announced once**, repeated every hour (CRITICAL) or 6 hours (WARNING) while it lasts, and resolved
   once. The state lives in `alert_state`; a conditional `UPDATE ... RETURNING` lets exactly one app instance send
   (tested with two concurrent checks on real Postgres). A message no channel accepted is released and retried.
4. **Channels:** Telegram bot and/or email to an ops mailbox (Resend). Both optional; without them alerts are logged
   (`"event":"alert"`) and production logs a warning at startup.
5. **Dead-man's switch:** after every complete check the app calls `ALERT_HEARTBEAT_URL`, the ping URL of an outside
   monitor. A check that throws does not ping. If the pings stop (VPS down, app crashed, check stuck), the outside
   monitor alerts by itself. The same outside monitor should also check `https://<domain>/healthz`. Which provider
   is the owner's choice (several have free plans); nothing in the code depends on it.
6. **Runbook per rule** in `docs/alerts.md`: meaning, severity, three checks, the fix. Two read-only helpers:
   `ramz.sh alerts` and `ramz.sh sql "..."` (as the read-only backup role: a typo cannot change data).
7. Migration additive only (`job_runs`, `alert_state`, a tiny partial index for the money-problem events), so it is
   safe under expand/contract (ADR-050).

## Pros

- **No new service to run, secure or pay for**: one table pair, one job, plain SQL. A junior engineer can read the
  whole thing in an hour.
- Rules are pure functions with tests on both sides of every threshold; the SQL and the send-once logic are tested on
  real Postgres; the boot test runs a real check in the production container (backup age, disk, certificate).
- Messages hold counts and rule names only: no customer data leaves to Telegram or the mailbox.
- The outside monitor covers the one thing an in-app check cannot: the app itself being dead.

## Cons

- **No graphs and no history.** You learn that something is wrong, not how it trended. Prometheus/Grafana would give
  both, at the cost of four more services.
- The traffic signals (5xx, p95, refused webhooks) are per app instance and lost on restart. With one active instance
  that is all traffic; right after a deploy the window starts empty.
- p95 comes from at most 20,000 recent requests in memory: fine for one office, not for heavy traffic.
- A rule that flips on and off around its threshold sends a message each time it starts again (no "must fire for N
  minutes" yet).
- `paid_waiting` fires outside working hours if paid tickets wait overnight (WARNING, repeated every 6 hours).

## What can go wrong

- **Telegram or the mailbox is down** when it matters: both channels are tried; if both fail the message is retried
  every minute, and the log has it. The dead-man's switch is independent of both.
- **The alert check itself breaks** (a bad deploy): it throws, does not ping, and the outside monitor alerts within
  minutes. This is why the dead-man's switch is not optional.
- **The heartbeat URL leaks**: someone could ping it and hide an outage. It is in `env/app.env` (0600) like any
  secret.
- **Alert fatigue**: too many WARNINGs and people mute the channel. Revisit thresholds after the first month.
- **The bot token leaks**: someone can post into the ops chat (not read the app's data). Revoke it in @BotFather.

## Revisit when

- More than one VPS, or more than one active app instance: move traffic signals to a shared store or a metrics
  system.
- Someone needs graphs or history (capacity planning): Prometheus + Grafana, or a hosted service after a privacy
  review.
- The same alert flaps more than a few times a week: add a "for N minutes" condition to that rule.
