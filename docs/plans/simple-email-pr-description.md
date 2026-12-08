## Simpler emails: Nodemailer + Mailtrap in development, Resend in production, no bounce webhook (ADR-044)

### Why

The M5 email code had three layers: the outbox worker, a Resend adapter, and a signed bounce webhook with a
suppression list and admin screens. You asked for the simplest version that is still safe. Your decision was "simple,
keep the outbox, use Nodemailer and Mailtrap in dev".

### What changed

- **How emails are sent depends on `NODE_ENV`** (`config.js`, `emailSettings`):
  - **Production:** Resend, with the unchanged `fetch` adapter. `RESEND_API_KEY` and `EMAIL_FROM` must be set
    together, and `SMTP_HOST` is **refused**.
  - **Development and tests:** SMTP through Nodemailer to Mailtrap, using `SMTP_HOST`, `SMTP_PORT` (default 2525),
    and `SMTP_USER` with `SMTP_PASS` set together. A Resend key in a development `.env` is ignored.
- **SMTP details:**
  - The connection must be encrypted (STARTTLS) for any server other than localhost; port 465 uses TLS from the
    start.
  - Connection, greeting and socket timeouts are 10 s each.
  - One connection object is created and reused.
  - SMTP failures are mapped onto the existing decisions in `email.policy.js`:

    | SMTP failure | Decision  |
    | ------------ | --------- |
    | wrong login  | config    |
    | 5xx reply    | permanent |
    | 4xx reply    | transient |
    | no reply     | transient |

  - The SMTP error text is never stored or logged, because it can repeat the customer's address.
- **Kept unchanged:**
  - the outbox worker (ADR-040), so emails are not lost or sent twice;
  - the email templates;
  - the booking email validation;
  - `email:preview`.
  - `email:send-test` now sends through SMTP to Mailtrap.
- **Removed:**
  - `POST /webhooks/resend`, the Svix signature check and `RESEND_WEBHOOK_SECRET`;
  - the `email_suppressions` table, dropped by migration `20261208150000_drop_email_suppressions`;
  - the worker's `SUPPRESSED` check;
  - `GET /admin/email-problems` and `GET /admin/tickets/:id/email`;
  - the `emailProblem` field on the admin ticket list and its UI;
  - `npm run email:webhook-test`.
- **New dependency:** `nodemailer` 10.6.4, pinned. It has no runtime dependencies, its licence is MIT-0, and
  `npm audit` reported 0 vulnerabilities.
- **Docs:** ADR-044 (new), ADR-041 marked as amended, the runbook (Mailtrap setup, production checklist, a weekly
  check of bounces in the Resend dashboard), security, tasks, history, a note in the build-guide, and `.env.example`.

### Test evidence (local, 2026-12-08, on top of `main` with M6)

- **Server** `npm run check` (lint, type check, tests on real Postgres and Redis, run the way CI runs them):
  **80 files, 1311 tests passed**.
- **New tests:**
  - `email.smtp.test.js`: Nodemailer is mocked, so there is no network. It checks the transport options, the
    message sent, the failure mapping, and that no SMTP text leaks.
  - Config tests: production refuses `SMTP_HOST`; `SMTP_USER` and `SMTP_PASS` must be set together; the password is
    never printed; a Resend key is ignored in development.
- **Client:** lint clean, **35 files, 284 tests passed**, `vite build` OK.
- **Prettier:** `--check --end-of-line auto` is clean.
- **Migration:** applied on the test database; `email_suppressions` no longer exists.

### Risks

- **Bounces and complaints are no longer handled by the app.** A dead address keeps receiving emails (one per
  booking, timeout or refund). A high bounce or complaint rate can make Resend pause the account. Mitigation: check
  the Resend dashboard weekly (runbook). The removed code is in git history (commits `dfcf32c` and `a200e7d`).
- **Development tests a different transport than production.** The Resend path is exercised only on staging or
  production.
- **The migration is irreversible for its rows.** No environment had real suppressions (no Resend account yet). The
  migration's comment shows how to export the rows first if needed.
- **A server with `NODE_ENV=production` and `SMTP_*` set refuses to start.** This is intended, and the error is loud.

### Manual steps

1. Create a Mailtrap account and put its SMTP values and `EMAIL_FROM` in `server/.env`. Then run
   `npm run email:send-test -w server -- --to anyone@example.com`.
2. Apply the migration to each database: `npm run db:deploy -w server`.
3. On deploy, remove `RESEND_WEBHOOK_SECRET` from the server's secrets if it was set. The Resend webhook in the Resend
   dashboard, if one was ever created, can be deleted.

### Not verified

- A real send through Mailtrap: I have no credentials, and nothing was sent.
- A real send through Resend: there is still no account.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
