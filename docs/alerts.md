# Alerts: what each one means and what to do (T8.3, ADR-054)

Every minute the app checks the rules below. A firing rule sends one message (Telegram and/or email), repeats it
every hour (CRITICAL) or every 6 hours (WARNING) while it lasts, and sends one RESOLVED message when it stops. Without
a channel configured, alerts are only in the log: `sudo ./ramz.sh logs app | grep '"event":"alert"'`.

**First look, for any alert** (on the VPS, in `/opt/ramz/deploy`):

```bash
sudo ./ramz.sh alerts     # what is firing now, and when each background job last ran
sudo ./ramz.sh status     # are all containers up and healthy
sudo ./ramz.sh logs app   # the last 200 lines of the app log
```

`ramz.sh sql "..."` runs one query as the read-only backup role: it cannot change anything. Messages never contain
customer data: only counts, rule names and times. Look customers up in the admin screens, not in chat.

---

## job_stale

**Meaning:** a background job has not finished successfully for two of its intervals plus 5 minutes. CRITICAL for the
jobs that move money or bookings (`unpaid-ticket-expiry`, `ticket-timeout-sweeper`, `payment-reconcile`,
`refund-worker`), WARNING for the others (`assignment-drain`, `data-retention`, `email-worker`).

**Check:**

1. `sudo ./ramz.sh alerts`: `last_success_at` and `last_error_code` of the job.
2. `sudo ./ramz.sh logs app | grep '"job":"<job name>"'`: its errors.
3. `sudo ./ramz.sh status`: is the app container running and healthy?

**Fix:** if the app is down or unhealthy, `sudo ./ramz.sh restart`. If the job fails with a database code (`P1001`,
`P2010`...), check Postgres (`sudo ./ramz.sh logs postgres`). If it keeps failing after a restart, roll back
(`sudo ./ramz.sh rollback`) and open an incident: while `refund-worker` is stopped no refund is sent; while
`unpaid-ticket-expiry` is stopped unpaid bookings hold their slots.

## job_failing

**Meaning:** the last run of a job failed (a later success clears it). WARNING: one failure is often a blip (a network
hiccup to Moyasar or Resend); if it continues, `job_stale` follows.

**Check:** same as job_stale. **Fix:** usually none; the job retries every interval. Act if it lasts over 15 minutes.

## refund_failed

**Meaning:** at least one ticket is `REFUND_FAILED`: the refund worker gave up after its retries. A customer is owed
money. CRITICAL.

**Check:**

1. `sudo ./ramz.sh sql "SELECT t.public_code, r.attempts, r.last_error_code, r.amount_halalas FROM tickets t JOIN payments p ON p.ticket_id = t.id JOIN refunds r ON r.payment_id = p.id WHERE t.status = 'REFUND_FAILED'"`
2. The Moyasar dashboard: search the payment by the ticket code (it is in the payment description).
3. `sudo ./ramz.sh logs app | grep refund`.

**Fix:** admin screen "Refunds", button "retry" (it resets the attempts). If Moyasar keeps refusing, refund in the
Moyasar dashboard by hand and mark it there; tell the customer. Never leave this alert open overnight.

## money_problem

**Meaning:** in the last 24 hours a payment arrived that could not pay its ticket: wrong amount
(`payment_mismatch`), the ticket was already cancelled (`payment_after_cancel`), or the ticket was already paid
(`payment_duplicate`). The system queued a refund automatically. CRITICAL because money moved without a booking.

**Check:**

1. `sudo ./ramz.sh sql "SELECT e.type, e.created_at, t.public_code, t.status FROM ticket_events e JOIN tickets t ON t.id = e.ticket_id WHERE e.type IN ('payment_mismatch','payment_after_cancel','payment_duplicate') AND e.created_at > now() - interval '24 hours'"`
2. Is the refund done? The ticket status should move to `REFUNDED`; if `REFUND_FAILED`, see refund_failed.
3. Several in a short time: look for a cause (a price changed during checkout, a bug after a deploy).

**Fix:** usually only confirm the refunds succeed. The alert clears 24 hours after the last event.

## unpaid_stuck

**Meaning:** tickets are still `UNPAID` more than 2 hours after booking. Unpaid bookings expire after 30 minutes, so
expiry is not cancelling them. Common cause: Moyasar says the money was taken but it could not be matched to our
payment (`expiry_paid_payment_unmatched` in the log): expiry then keeps the ticket on purpose. CRITICAL.

**Check:**

1. `sudo ./ramz.sh logs app | grep expiry_paid_payment_unmatched`
2. `sudo ./ramz.sh sql "SELECT public_code, created_at FROM tickets WHERE status = 'UNPAID' AND created_at < now() - interval '2 hours'"`
3. `sudo ./ramz.sh alerts`: is `unpaid-ticket-expiry` running?

**Fix:** for a matched-money case, find the payment in the Moyasar dashboard (ticket code in the description) and
decide with the customer: keep the booking (an admin settles it) or refund it in the dashboard. If expiry is simply
not running, see job_stale.

## paid_waiting

**Meaning:** paid tickets have waited over 15 minutes for an employee. WARNING. Normal outside working hours or when
every employee is full; a problem during working hours.

**Check:** the admin dashboard (open tickets per employee, who is available); `sudo ./ramz.sh alerts` for
`assignment-drain`.

**Fix:** ask employees to mark themselves available, or raise an employee's capacity in the admin screens.

## email_failed / email_backlog

**Meaning:** `email_failed`: a customer email failed for good in the last 24 hours (bad address, provider refused).
`email_backlog`: the oldest email due has waited over 30 minutes (Resend down, key revoked, worker stopped). WARNING:
the booking itself is fine; the customer just did not get the email.

**Check:**

1. `sudo ./ramz.sh sql "SELECT kind, status, attempts, last_error_code, created_at FROM email_outbox WHERE status <> 'SENT' ORDER BY created_at DESC LIMIT 20"`
2. `sudo ./ramz.sh logs app | grep email`
3. The Resend dashboard: is the key active, is the domain verified?

**Fix:** a revoked key: new key, `env/app.env`, `sudo ./ramz.sh restart`. A bad address: contact the customer by
phone.

## db_connections

**Meaning:** more than 80% of Postgres connections are in use. WARNING. Each app instance uses up to 10; during a
blue/green switch there are two.

**Check:** `sudo ./ramz.sh sql "SELECT usename, application_name, state, count(*) FROM pg_stat_activity GROUP BY 1, 2, 3"`.

**Fix:** a leftover old colour after a failed deploy: `sudo ./ramz.sh status`, then `sudo ./ramz.sh restart`. Many
`idle in transaction`: a bug; restart and report it.

## server_errors / slow_requests

**Meaning:** `server_errors`: 10 or more answers with status 5xx in 5 minutes. `slow_requests`: 95% of requests took
over 2 seconds in 5 minutes. WARNING. Counted by the app itself, in memory.

**Check:** `sudo ./ramz.sh logs app | grep '"level":50'` (errors, each with a request id); `sudo ./ramz.sh status`;
`free -h` and `top` on the VPS for memory and CPU.

**Fix:** right after a deploy: `sudo ./ramz.sh rollback`. Otherwise find the failing path in the log.

## webhook_rejected

**Meaning:** 5 or more Moyasar webhooks refused in 15 minutes because their secret token was wrong. Either the
`MOYASAR_WEBHOOK_SECRET` no longer matches the dashboard (after a rotation), or someone is sending fake webhooks.
WARNING: payments are still confirmed by the return page and the reconciliation job, just later.

**Check:** the Moyasar dashboard webhook settings and its delivery log; `sudo ./ramz.sh logs app | grep webhook`.

**Fix:** set the same secret in both places (runbook, "Rotating secrets"). If Moyasar shows no failed deliveries, the
requests are not from Moyasar: nothing to fix, they are refused.

## backup_stale

**Meaning:** no successful backup for over 3 hours (backups run hourly), or none ever on this server. CRITICAL: if
the server dies now, more than 3 hours of bookings are lost.

**Check:**

1. `journalctl -t ramz-backup --since -6h`
2. `sudo ./ramz.sh backup` (run one now and read the error)
3. `ls -l /etc/cron.d/ramz-backup`

**Fix:** a bucket key that expired or was revoked: update `env/backup.env`. Cron file missing: runbook "Backups and
restore", step 5. Disk full: see disk_low.

## disk_low

**Meaning:** less than 15% of the server disk is free (CRITICAL below 5%). A full disk stops Postgres, and with it the
whole site.

**Check:** `df -h /`; `sudo docker system df`; `sudo du -sh /var/lib/docker/volumes/*`.

**Fix:** `sudo docker image prune -a` removes images no container uses (old versions; keep the last two for
rollback: they are pulled again if needed). Logs are rotated already (5 x 20 MB per container). If the database
itself is large, upgrade the VPS disk in hPanel.

## certificate

**Meaning:** the HTTPS certificate expires in under 14 days (CRITICAL under 3), or it could not be read. Renewal
normally happens 30 days before expiry, so this means renewal is failing. When it expires, browsers block the site.

**Check:** `sudo ./ramz.sh logs certbot`; `sudo ./ramz.sh logs nginx`; DNS still points at this server.

**Fix:** port 80 must reach Nginx (Hostinger firewall), then
`docker compose -f compose.yml --env-file state/images.env exec certbot certbot renew` and wait for the next Nginx
reload (6 hours) or `sudo ./ramz.sh restart`.

## The dead-man's switch (outside monitor)

Not a rule here: the app calls `ALERT_HEARTBEAT_URL` after every complete check. If those calls stop for 5 minutes
(the VPS is down, the app crashed, the alert check is stuck), the outside monitor alerts you on its own. That is the
alert for "everything above stopped working". **Check:** `sudo ./ramz.sh status`; can you reach the site? **Fix:**
runbook, "Troubleshooting"; if the VPS is gone, "Restore after a disaster".
