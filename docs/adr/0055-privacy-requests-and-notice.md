# ADR-055: Customer privacy requests and agreement retention (no privacy page)

- **Status:** Accepted, 2026-12-09 (T8.4). Related: ADR-042 (retention job), ADR-053 (backup retention), plan section 7,
  plan decision Q15. **Not legal advice:** the procedures and the periods are for a qualified Saudi lawyer to confirm
  before launch ([privacy-lawyer-notes.md](../privacy-lawyer-notes.md)).

## Context

The Personal Data Protection Law (PDPL) gives a customer the right to a copy of their data and to its erasure, and
expects a privacy notice before data is collected. Before T8.4 the site had none of this: retention (ADR-042) cleaned
old tickets automatically, but there was no way to answer one customer's request, no notice, monthly package
agreements were never cleaned.

Customers have no accounts: a booking is a ticket code plus the phone and email they typed. So "who is asking" has to
be proved with something only the customer holds.

## Decision (the owner chose each option on 2026-12-09)

1. **Requests are handled by an admin on the server**, not on the website:
   `ramz.sh customer-data export|erase CODE ADMIN_EMAIL [--yes]` (`server/scripts/customer-data.js`). The phone is asked
   on the terminal, never an argument (shell history).
2. **Identity: ticket code AND the phone used for it** (same normalisation as tracking; one answer, `NO_MATCH`, for
   every mismatch). The request then covers every ticket and agreement with the **same phone and the same email** as
   that ticket: the code proves one booking, phone plus email is the customer. Only an active ADMIN may run it.
3. **Export:** JSON of those tickets (service, branch, status, price, name, phone, email, the form answers with their
   labels, payments, refunds, emails sent) and agreements. Written to stdout, so `> file` captures it.
4. **Erase = "remove personal, keep money":** the same removal the 24-month retention does, done early. Blank: name,
   phone, email, form answers (labels kept), idempotency key and fingerprint; the emails' address and content (an
   unsent email is marked FAILED, it has no address any more); agreements' name, phone, email. Kept: ticket number,
   service, price, dates, status, payments, refunds, events, audit log. A `customer_data_removed` event with
   `reason: customer_request` and the admin as actor.
5. **Refused while anything is open:** any of the customer's tickets not COMPLETED/REFUNDED/CANCELLED, or an agreement
   not EXPIRED/CANCELLED. The rows are locked first and the decision is made on the locked rows, in one transaction,
   so a payment cannot land between the check and the erase. Without `--yes` it only lists what would happen.
6. **Audit:** every export and erase writes `customer.data_exported` / `customer.data_erased` (admin, ticket code).
   Logs never hold customer data; script errors print a code only.
7. **Agreement retention (Q15):** EXPIRED and CANCELLED agreements are anonymised 24 months after their last period
   ended (or after creation, if they never started), by the hourly retention job. New column `anonymized_at`
   (additive migration).
8. **No privacy page and no notice line (owner's decision, 2026-12-09).** A first version built an Arabic `/privacy`
   page with a cookie statement, a notice line with a link under the booking button, `LEGAL_*` settings required in
   production and an API serving the retention periods. The owner reviewed it in the browser and asked to remove it;
   all of it was removed before the commit. **Risk accepted by the owner:** the PDPL expects customers to be told,
   before their data is collected, what is collected, why, with whom it is shared and for how long. Without a notice
   the site may not meet that. The facts such a notice would need are kept in
   [privacy-lawyer-notes.md](../privacy-lawyer-notes.md), and the go-live checklist (T8.7) gets an open line "privacy notice: decided with
   the lawyer".

## Pros

- No new attack surface: no public erase or export endpoint that could be abused to delete or read someone's data.
- One definition of "removed" for retention and requests; tests on real Postgres prove the money stays.
- Small: one service, one script, no new route, no dependency.

## Cons

- A request needs a human: a customer cannot do it alone at 2 a.m. Fine at this volume.
- A customer who lost the ticket code cannot prove identity by this rule; staff must decide case by case (runbook).
- A customer who used two emails with one phone is two "customers"; each needs its own request.
- Erased data stays in encrypted backups up to 93 days. A restore from before an erase brings it back: the runbook
  says to repeat the erase after any restore (keep the audit rows: they list which codes).
- **No privacy notice on the site** (decision 8): customers are not told about processing, sharing (Resend in the US,
  Moyasar, hosting) or retention. A legal risk until the lawyer decides; adding a page later is a small change.

## What can go wrong

- **Someone who knows a customer's code and phone** (a family member) can get an export from staff. The same pair
  already shows the ticket on the tracking page; the export adds the email and answers. Staff send the export only to
  the email on the ticket (runbook).
- **A restore after an erase** brings the data back (above).
- **A regulator or customer complaint** about the missing notice (decision 8).
- **Accounting rules require the customer's name on money records** for a period: then "keep money" must also keep the
  name for that period. Open question for the lawyer and the accountant.

## Revisit when

- The lawyer's review comes back (whether a notice is required, consent, transfer abroad, retention of money records).
- Request volume grows (a self-service request form with an email confirmation link).
- Customers get accounts (identity by login instead of code plus phone).
