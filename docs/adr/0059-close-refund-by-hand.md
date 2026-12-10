# ADR-059: An admin can close a failed refund by hand

Date: 2026-12-10. Status: Accepted. Resolves finding F24 of the M8 plan. Extends ADR-034 and ADR-035.

## Context

The admin page said "هناك مشكلة في الاسترجاعات". Three refunds had stopped, all on purpose (ADR-034: never refund a
payment we cannot prove is ours):

- dev database: two sandbox payments from 1-2 Dec, made before ADR-030 moved the link to our id at the end of the
  Moyasar description, so the worker could not match them (`GATEWAY_PAYMENT_MISMATCH`);
- design-preview database: a fake ticket with an invented Moyasar id (`GATEWAY_PAYMENT_NOT_FOUND`).

The admin's only button, "retry", repeats the same check, so such a refund stays REFUND_FAILED for ever and the
critical `refund_failed` alert fires at every check. The same will happen in production whenever money is returned
outside the system (a bank transfer, a refund made in the Moyasar dashboard that the worker cannot see as a full
refund, a partly refunded payment). The owner chose an admin action over a runbook-only database fix (2026-12-10).

## Decision

1. New refund status `MANUAL` and columns `closed_at`, `closed_by_id`, `close_note` (migration
   `20261210120000_refund_manual_close`, additive). A CHECK makes MANUAL impossible without who, when and a 10-500
   character note.
2. `POST /api/v1/admin/refunds/:refundId/close` with `{ note }`: admin only, CSRF, per-admin rate limit shared with
   the other refund actions. One transaction in the worker's lock order (ticket, then refund). Only a FAILED refund
   (409 `REFUND_NOT_FAILED` otherwise, so a retry and a close at the same moment cannot both win).
3. A REFUND_FAILED ticket becomes REFUNDED through the single writer (the transition already existed: "an admin
   refunded it by hand"); its `refunded` event carries `byHand: true` and the refundId. A ticket in another state (a
   duplicate charge) stays and gets a `refund_closed_by_hand` event. Audit row `refund.close_by_hand`.
4. Moyasar is never called and no email is sent: the person who returned the money tells the customer.
5. Statistics count MANUAL refunds as money returned (dated by the `refunded` event), because the admin states the
   customer has the money back.
6. The page shows a warning card: what the action means, the amount, that it cannot be undone, and a required note.

## Pros

- A stuck refund can be ended with a record of who, when and why, instead of an unaudited database edit.
- The alert stops once a person has dealt with the money, so a real new failure is noticed again.
- No new ticket state; reuses the existing transition and the single writer.

## Cons

- It is a statement, not a check: the system cannot verify the money really went back.
- Test payments that never took money are also recorded as "refunded" (the note says so), which slightly overstates
  refunded money in a test database. Production has no such payments.
- Final: there is no "undo". A wrong close needs a database correction by runbook.

## What can go wrong

- An admin closes a refund the customer never received. Mitigation: required note, audit row with their id, the
  warning card, admin-only, and the reconciliation report still compares payments with Moyasar.
- A worker attempt racing with the close: impossible, the worker only touches PENDING rows and the close only FAILED
  rows, both with conditional updates under the same locks.

## Revisit when

- Admins close more than a few refunds a month: find out why the worker fails and fix that instead.
- Partial manual refunds are needed (today the full refund amount is assumed).
