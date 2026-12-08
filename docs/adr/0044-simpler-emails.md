# ADR-044: Simpler emails: Nodemailer and Mailtrap in development, Resend in production, no bounce webhook

- **Status:** Accepted, 2026-12-08. This was your decision: "simple, keep the outbox, use Nodemailer and Mailtrap in dev".
  Branch `refactor/simple-email`.
- **Amends:** ADR-041. The Resend adapter stays, but only in production. The signed bounce webhook, the suppression
  list, the admin "email problems" list and the bounced flag are **removed**. ADR-040 (the outbox worker) is
  unchanged.

## Context

M5 built emails in three layers:

1. The outbox and its worker (ADR-040).
2. A Resend adapter.
3. A signed Resend webhook that recorded bounces and complaints in `email_suppressions`. Admins saw those addresses
   masked, could reveal one in an audited request, and saw a flag on open tickets (ADR-041).

You asked why it was not as simple as Resend's five-line example, and asked for the simplest version that is still
safe. You also wanted development to send through Nodemailer and only production through Resend.

The three choices compared on 2026-12-08:

| Option                                     | Lines (server) | Lost email if Resend is down | Duplicate after crash | Bounce handling  |
| ------------------------------------------ | -------------- | ---------------------------- | --------------------- | ---------------- |
| Keep everything (ADR-041)                  | ~1,100         | no                           | no (24 h key)         | automatic        |
| **Keep the outbox, drop bounces (chosen)** | ~800           | no                           | no (24 h key)         | Resend dashboard |
| Send directly after the booking            | ~100           | **yes**                      | possible              | none             |

## Decision

1. **Keep the outbox and the worker (ADR-040)** without change: same transaction as the state change, lease, retries
   with backoff, idempotency key, fenced finish. This is what stops lost and duplicated emails.
2. **The transport follows `NODE_ENV` only** (`config.js` `emailSettings`):
   - **production:** Resend, with the existing `fetch` adapter. `RESEND_API_KEY` and `EMAIL_FROM` must be set
     together. `SMTP_HOST` is **refused** in production, because a sandbox would swallow real customer emails.
   - **development and tests:** SMTP through **Nodemailer** to a sandbox such as **Mailtrap** (`SMTP_HOST`,
     `SMTP_PORT` defaulting to 2525, `SMTP_USER` and `SMTP_PASS` set together). A Resend key in a development `.env`
     is ignored. The worker starts only when `SMTP_HOST` and `EMAIL_FROM` are set.
3. **SMTP details:**
   - Implicit TLS on port 465. On other ports, STARTTLS is **required** for any non-local host, so the password never
     travels in clear text.
   - 10 s connection, greeting and socket timeouts.
   - One cached transporter.
   - No message id is stored.
   - SMTP failures are mapped onto the existing decisions in `email.policy.js`:

     | SMTP failure | Mapped to            | Decision              |
     | ------------ | -------------------- | --------------------- |
     | `EAUTH`      | 401 `smtp_auth`      | config: the run stops |
     | 5xx reply    | 422 `smtp_rejected`  | permanent             |
     | 4xx reply    | 503 `smtp_try_later` | transient             |
     | no reply     | 0                    | transient             |

     The SMTP error text is never kept, because it can repeat the address.
4. **Removed:**
   - `POST /webhooks/resend` and its Svix signature check;
   - `email_suppressions`, dropped by migration `20261208150000_drop_email_suppressions`;
   - the worker's `SUPPRESSED` check;
   - `GET /admin/email-problems` and `GET /admin/tickets/:id/email`, the audited reveal;
   - the `emailProblem` field on the admin ticket list, and its UI;
   - the `RESEND_WEBHOOK_SECRET` setting;
   - `npm run email:webhook-test`.
5. **Kept:**
   - the booking email validation (T5.6), which is input validation and not part of bounce handling;
   - the templates;
   - `email:preview`;
   - `email:send-test`, which now sends through SMTP to Mailtrap.
6. **New dependency:** `nodemailer` 10.6.4, pinned. It has no runtime dependencies, its licence is MIT-0, and
   `npm audit` reported 0 vulnerabilities on 2026-12-08. It is loaded in production too but never called there.

## Pros

- About 300 fewer server lines, one less public endpoint, one less secret and one less table.
- Development emails never reach a real person. Mailtrap shows them as a customer would see them, HTML and text.
- The guarantees that matter stay in place: an email is not lost when Resend has a bad minute, and a retry after a
  crash does not send twice.

## Cons

- **Nobody is told when an address bounces or complains.** The worker keeps emailing it, once per booking, timeout
  or refund.
- Development tests a different transport than production (SMTP against the Resend API). The real Resend path is only
  exercised on staging or production.
- SMTP has no idempotency key, so a crash in development can deliver an email twice to the sandbox. This is harmless
  there.
- One new dependency to keep updated.

## What can go wrong

- **The bounce or complaint rate climbs** (customers mistype addresses), and Resend may pause sending for the
  account. Mitigation: look at Resend's dashboard (Emails, then Bounced and Complained) every week. If the rate goes
  above about 2%, reopen this ADR; the removed code is in git history (ADR-041, commits `dfcf32c` and `a200e7d`).
- **Staging runs with `NODE_ENV=production`** and so needs a real Resend key. That is intended: staging tests the
  production path. Use Resend's sandbox sender `onboarding@resend.dev` there until the domain is verified.
- **The drop migration deletes recorded suppressions.** No environment had real ones (no Resend account, decision 6),
  but run the export in the migration's comment first if one does.
- **Someone sets `NODE_ENV=production` on a laptop** with SMTP settings. The server refuses to start (`SMTP_HOST is
for development only`), which is safe and loud.

## Revisit when

- The Resend dashboard shows a real bounce or complaint problem, or customers complain about unwanted emails.
- The office wants to see email failures inside the admin pages (today: log `email_failed` and the outbox table).
