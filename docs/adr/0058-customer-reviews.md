# ADR-058: Customer reviews: verified by ticket, approved by an admin

Date: 2026-12-10. Status: Accepted. Part of T8.8. Replaces decision 4 of ADR-057 (reviews as a list in the code).

## Context

The homepage section "ماذا يقول عملاؤنا؟" (ADR-057) had no reviews. The owner asked for a form where customers post a
review with a rating, shown as real reviews. The owner also asked for invented reviews shown to customers as real;
that was declined (misleading customers, consumer-protection risk). Invented samples exist for the local dev server
only (`client/src/lib/testimonials.sample.js`, data behind `import.meta.env.DEV`, absent from the build: checked by
grepping `client/dist`).

Owner's decisions (2026-12-10): real customers only, admin approval before publishing, the customer types the name
shown.

## Decision

1. **Table `reviews`** (migration `20261210100000_customer_reviews`, additive): one review per ticket (unique
   `ticket_id`), `display_name` 2–40, `rating` 1–5, `body` 10–600, `status` PENDING / APPROVED / HIDDEN, `consent_at`,
   `decided_at` + `decided_by_id` (both or neither). CHECK constraints repeat the app's limits.
2. **`POST /api/v1/reviews`** (public, CSRF): ticket code + phone, exactly like tracking: one query, the same 404 for a
   wrong phone or an unknown code, and the SAME per-code throttle as `/track` (guesses on either page count together).
   Only a COMPLETED ticket (409 `REVIEW_NOT_ALLOWED`); a second review 409 `REVIEW_EXISTS`. `consent: true` required.
   Honeypot `website`. Links refused. 10 submissions per IP per hour.
3. **`GET /api/v1/reviews`** (public): the 12 newest APPROVED, with only name, rating, text, service name and date.
   No ticket code, phone or customer name.
4. **Admin** `GET /admin/reviews?status=`, `POST /admin/reviews/:id/approve|hide`: conditional update (two admins at
   once give one decision), an audit row per change, reversible. The words are never edited.
5. **Privacy:** the customer-data export includes the review; the erase deletes it, published or not. The automatic
   retention anonymisation of old tickets does NOT delete an approved review: the customer consented to publish it
   under a name of their choice.

## Pros

- Every published review is from a real, finished order, and a person checked it first.
- No customer data is public; the shown name is what the customer typed.
- Reuses the tracking identity proof and throttle: no new way to guess ticket ownership.

## Cons

- Someone needs to look at the queue; reviews wait until then (no alert or email for new reviews yet).
- Only customers who kept the ticket code can review.
- A customer with several tickets can post several reviews (one per completed ticket).

## What can go wrong

- An admin approves a review with a phone number or an insult in it. Mitigation: the form and the admin page say so;
  hiding is one click.
- Anyone who knows a code and phone can review that ticket: the same trust level as tracking it.
- Review bombing with many completed tickets is unlikely (each needs a paid, completed order).

## Revisit when

- The queue gets busy: add a count badge on the admin nav and a daily email.
- Reviews should appear per service page, or need answers from the company.
