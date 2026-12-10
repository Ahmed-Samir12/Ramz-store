# Handover

Written 2026-12-11 at the end of M8 (T8.7). For the next person who maintains or runs this system. It does not repeat
other documents; it says where things are and what is still open.

## What the system is

Online booking for شركة الرمز الرقمية للخدمات العامة والتعقيب: a customer picks a service and a branch, fills in the
service's form, pays with Moyasar, and tracks the ticket with its code and phone number. A paid ticket is assigned
automatically to an available employee of that branch, who completes it within 24 hours and tells the customer on
WhatsApp; if the deadline passes, the money goes back automatically. Admins manage the catalog, branches, employees,
refunds, reviews and statistics. Scope and glossary: [requirements.md](requirements.md).

**Stack:** Express 5 (Node 24), Postgres 17 with Prisma 7 (raw SQL for the important queries), Redis 7 (sessions,
rate limits), React 19 + Vite, Moyasar (payments), Resend (production email), Mailtrap (development email). One
Hostinger VPS with Docker Compose, Nginx and certbot; blue/green deploys ([ADR-048](adr/0048-hosting-and-topology.md)
to [ADR-050](adr/0050-release-process.md)).

## Where to start

| You want to                                           | Read                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| Run it on your computer                               | [runbook.md](runbook.md) "First run"                                          |
| Understand why something is so                        | [adr/](adr/README.md) (60 decisions, each with pros, cons and "revisit when") |
| Find your way in the code                             | [code-tour.md](code-tour.md)                                                  |
| Operate it on the server                              | [vps-guide.md](vps-guide.md), then [runbook.md](runbook.md)                   |
| Answer an alert                                       | [alerts.md](alerts.md)                                                        |
| Do an office task (service, branch, employee, refund) | [runbook.md](runbook.md) "Office procedures"                                  |
| Open the site to customers                            | [go-live-checklist.md](go-live-checklist.md)                                  |
| Know every setting and who owns it                    | [environment.md](environment.md)                                              |
| Know what changed and when                            | [history.md](history.md)                                                      |

**Rules that keep it safe** (each has an ADR; break one only with a new ADR):

- Ticket status changes only through `tickets.repository.js` (one writer); refunds always fetch the payment first and
  never refund twice ([ADR-034](adr/0034-refund-worker.md)).
- Migrations are hand-written, additive first (expand/contract), so a rollback never needs a database change.
- Every admin action is in the audit log. Customer data goes out only by ticket code + phone
  ([ADR-055](adr/0055-privacy-requests-and-notice.md)).
- Exact dependency versions; a new dependency needs an ADR.
- Before every push: `npm run check`. Time-related tests also run in `America/Los_Angeles` (through PowerShell: Git
  Bash drops `TZ`).

## State on 2026-12-11

**Built and tested:** everything in [tasks.md](tasks.md) marked done. Last full run: server 1455/1455 (also in Los
Angeles time), client 377/377, lint and format clean, `npm audit --omit=dev` 0, image scan passing.

**Not running anywhere yet:** no VPS, domain, certificate, Resend account or live Moyasar account exists. The
repository side of deployment is done; the rest is the owner's part of the [go-live checklist](go-live-checklist.md).

**NOT VERIFIED (needs staging or an outside party):**

- Payments in a real browser with the Moyasar sandbox on staging, and Moyasar webhook delivery (T3.7).
- Load targets: missed on the laptop (booking p95 10.2 s against 500 ms; limits measured as disk commit time and a
  CPU shared with the load tool). Must be run on the staging VPS ([ADR-056](adr/0056-e2e-load-and-resilience.md)).
- Lighthouse performance (laptop figures not trustworthy, [ADR-060](adr/0060-site-polish-and-release-safety.md)).
- Real email delivery through Resend (T5.5), and the Nginx configuration on a real server (checked by the CI boot test
  only).
- An outside penetration test (recommended in [security.md](security.md)).

**Accepted risks (decided by the owner, written down):**

- RPO 1 hour, no WAL archiving ([ADR-053](adr/0053-backups-and-restore.md)); payments from the lost hour are found with
  `ramz.sh reconcile`.
- One VPS is one failure domain: recovery means a rebuild from backup, target 2 hours.
- No error-tracking service; logs and alert rules only (Q5).
- No privacy notice page for now; lawyer review pending ([ADR-055](adr/0055-privacy-requests-and-notice.md),
  [privacy-lawyer-notes.md](privacy-lawyer-notes.md)).
- Booking creates an unpaid ticket before payment (F19, kept); the pay page works only in the browser that booked (H6,
  Q8).
- 9 Debian base-image findings with no fix published yet ([security.md](security.md), "T8.5"); the CI scan fails as
  soon as a fix exists.
- A refund closed by hand is the admin's statement; the system cannot check it ([ADR-059](adr/0059-close-refund-by-hand.md)).

**Open findings** (full text in [plans/m8-release-plan.md](plans/m8-release-plan.md) "Findings"), none blocking:

| Id            | What                                                                   | Suggested next step                                     |
| ------------- | ---------------------------------------------------------------------- | ------------------------------------------------------- |
| F4            | `server/.env.example` password differs from `docker-compose.yml`       | Make them match; local set-up only                      |
| F9            | Webhook limit 300 per 15 min per IP                                    | Kept; watch `webhook_rejected` after launch             |
| F15           | ESLint 9 out of support (dev tool)                                     | Upgrade in its own PR                                   |
| F17, F18, F23 | Rare test failures seen once each, not reproduced                      | Rerun the suite when they appear; look at timing        |
| F21           | With Redis down, requests hang until it returns instead of a quick 503 | Short command timeout for the session store and limiter |
| F25           | One 243 KB script and 62 KB stylesheet for every page                  | Split after the staging Lighthouse run                  |

## People and accounts

Accounts the business must own (not a person): GitHub organisation or repository, GHCR, Hostinger, the domain, Moyasar,
Resend, the backup bucket, the Telegram group. Secrets live only in `deploy/env/*.env` on each server and in the
owner's password manager, never in git or chat ([ADR-051](adr/0051-secrets-and-rotation.md)). The backup decryption
key exists only with the owner (password manager and offline copy); without it no backup can be read.
