# ADR-066: Customer service requests, published as catalog services; no required documents

- **Status:** Accepted, 2026-12-18 (branch `feat/customer-service-requests`). Related: ADR-012 (manual WhatsApp),
  ADR-023 (public and admin catalog), ADR-024 (form builder), ADR-039 (mark as notified, audited contact view),
  ADR-042 / ADR-055 (retention and privacy requests), ADR-043 (catalog assistant), ADR-050 (expand/contract).
- **Open owner decisions** are listed at the end. Nothing in them blocks the release; each has a default that is in the
  code today.

## Context

1. Customers who do not find a service in the catalog leave, or phone the office. The owner wants them to ask for it
   on the site, and the office to answer by publishing the service and telling the customer on WhatsApp.
2. The product no longer collects documents. `services.required_docs_ar` was shown on the service page, typed in the
   admin editor and repeated by the assistant ("المستندات المطلوبة"), which told customers to prepare papers the
   platform never receives.

## Update 2026-12-19: one button per category, requests belong to a category

The client asked for the button **once at the end of each service type** (category page: خدمات الأفراد, المنشآت…), not
after every service group as first built. The text below describes the result.

- **Why the data changed too, not only the button:** with one button per page there is no group to inherit. Guessing one
  would store wrong data, and asking the customer to pick one is a question they cannot answer (they did not find the
  service). So the request now points to the category, and the **admin** picks the group when creating the service.
- **Migration `20261219090000_service_request_category`:** adds `category_id` (backfilled from the group), drops
  `service_group_id`. A drop normally waits for a later release (ADR-050); here the table has never been released, and
  both migrations ship together. A second migration was written instead of editing the first, which is already applied
  to development databases (an edited migration fails the Prisma checksum).
- **Pros:** a shorter, cleaner page; an honest record; a simpler admin filter. **Cons:** the admin has one more choice
  (pre-selected when the category has a single visible group), and the request no longer hints at the group.
- **What can go wrong:** once this is released, going back to groups would need a real expand/contract change.

## Decision

### 1. A dedicated module, not a booking

`server/src/modules/service-requests/` (routes, controller, service, repository, schemas, policy, reference), in the
modular-monolith layout of ADR-001/ADR-019. A request is **not** a ticket: no ticket, payment, payment intent, event,
deadline or email is created. The customer books the new service later through the normal flow.

### 2. Data model (migration `20261218100000_service_requests`, additive)

Table `service_requests`; enums `ServiceRequestStatus` (`PENDING`, `IN_REVIEW`, `SERVICE_CREATED`, `REJECTED`) and
`ServiceRequestSource` (`WEBSITE`, set by the server only).

| Column                                             | Why                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------- |
| `public_ref` UNIQUE, CHECK `^SR-[…]{8}$`           | Opaque, random (CSPRNG, 31^8), not sequential; the only thing the customer sees |
| `category_id` FK RESTRICT                          | The category page (service type) the customer was on                            |
| `customer_name`, `customer_phone`, `description`   | Personal data; blanked by retention / erase (`anonymized_at`)                   |
| `requested_name`                                   | What the customer asked for; kept after anonymization (catalog data)            |
| `idempotency_key` UNIQUE, `request_fingerprint`    | Same scheme as bookings (T2.3)                                                  |
| `reviewed_at/by`, `decided_at/by`, `reject_reason` | Who did what; pairs enforced by CHECKs                                          |
| `created_service_id` UNIQUE FK RESTRICT            | One service per request, one request per service                                |
| `notified_at/by`                                   | The admin confirmed the WhatsApp message was sent                               |

CHECK constraints make illegal rows impossible, whatever the code does: `SERVICE_CREATED ⇔ created_service_id`,
`SERVICE_CREATED/REJECTED ⇔ decided_at`, `reject_reason` only when `REJECTED`, `notified_at` only when
`SERVICE_CREATED`, all who/when pairs, the phone format (or blank once anonymized) and every length.

**One index**, `(status, created_at)`: the admin queue and every status filter (oldest first for open requests, newest
first for closed), the per-status counts, and the retention scan. Not added, on purpose: a category index (the category
filter is combined with a status and the table is small; revisit at ~100k rows), a phone index (the per-phone checks
run on one submission at a time and the privacy script is rare; revisit with EXPLAIN when the table grows).
`created_service_id` and the two other UNIQUEs already have their own index.

### 3. Public submission `POST /api/v1/service-requests`

- Body `.strict()`: `categorySlug`, `fullName` (2–80), `phone` (≤32, normalized on the server with
  `shared/phone.js`), `requestedName` (2–120), `description` (10–1000, line breaks kept), honeypot `website`. A status,
  source, price, service id, admin id, email, branch or file field is a 400 `unrecognized_keys`.
- The category is named by its **public slug** (the public catalog exposes no ids) and must be active; anything else is
  the same 400 `invalid_category`.
- Abuse: CSRF and the global limit (app.js), a per-IP limit of 5 per hour (every attempt counts), the
  `Idempotency-Key` header (booking's `requireIdempotencyKey`; a retry replays the same reference, a changed body with
  the same key is 409), at most 3 open requests per phone in 24 h (429 `TOO_MANY_SERVICE_REQUESTS`), and the same open
  request (phone + category + name, case-insensitive) is a 409 `DUPLICATE_SERVICE_REQUEST`.
- The insert is one statement with `ON CONFLICT DO NOTHING`, so a reference collision or a parallel retry never aborts
  anything; the service retries with a new reference or replays.
- Answer: `{ request: { reference } }` only. Never the id or the phone. Nothing about the customer is logged.

### 4. Admin endpoints (behind the `/api/v1/admin` gate of app.js and the router's own guards)

`requireStaff → requirePasswordChanged → requireAdmin`, per-admin rate limits, CSRF:

| Route                                                   | What                                                                                                                                                |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/service-requests?status=&categoryId=`       | Queue and filters, plus counts per status. **No name, phone or description**                                                                        |
| `GET /admin/service-requests/:requestId`                | Detail with name, phone, WhatsApp link. **Every view audited** (`service_request.contact_viewed`, ADR-039 practice); none for an anonymized request |
| `POST …/:requestId/review`                              | `PENDING → IN_REVIEW` (repeat: no change)                                                                                                           |
| `POST …/:requestId/reject` `{ reason? }`                | `PENDING` or `IN_REVIEW` → `REJECTED`, internal reason ≤ 500 (repeat: no change)                                                                    |
| `POST …/:requestId/create-service` (admin service body) | Create, publish and link the service (below)                                                                                                        |
| `POST …/:requestId/notified`                            | The admin confirms the WhatsApp message was sent (idempotent)                                                                                       |

Every change is one conditional `UPDATE … WHERE status IN (…)` with the database clock, and its audit row in the same
transaction. A closed request answers 409 `SERVICE_REQUEST_CLOSED`.

### 5. Create the service from a request: one transaction, the catalog rules in one place

`catalog-admin.service.js` gained `createServiceInTransaction(tx, actorId, data, { requireActiveGroup })`: the exact
code `createService` already ran (group check, booking-form rules, insert, `service.create` audit row), now callable
inside a caller's transaction. `createService` itself calls it, so there is still one implementation.

`service-requests.service.createServiceFromRequest` runs, in **one** transaction:

1. `SELECT status … FOR UPDATE` on the request. A second admin waits on this lock and then reads the committed
   `SERVICE_CREATED` (READ COMMITTED re-reads the row after the wait), so it gets 409 and creates nothing.
2. `createServiceInTransaction` with the request body validated by the **same** `createServiceBody` schema as the
   catalog (price text → halalas, pricing model and unit rules, the form builder JSON, credential fields refused,
   slug rules). The group must be visible (group and category active): the service is published at once.
3. The conditional link `UPDATE … SET status = 'SERVICE_CREATED', created_service_id = …` (must move exactly 1 row).
4. Audit `service_request.service_created`.

A taken slug, an invalid form, a hidden group or a closed request rolls **everything** back: no orphan service, no
half-linked request, no audit row. `bumpCatalogVersion()` (chat cache, ADR-043) runs only after the commit.
`UNIQUE(created_service_id)` and the CHECKs are the second line if the code is ever wrong. The new service is `active`
(database default) and has `required_docs_ar = '{}'`.

Module boundary: `service-requests → catalog-admin` only. `catalog-admin` never imports `service-requests`, and
`service-requests` never imports the public catalog or chat (`module-boundaries.test.js`).

**Product decision (owner):** the new service is published in the **public catalog** for everyone, not as a private
quote for the requester. Its price is the catalog price.

### 6. WhatsApp (manual, ADR-012)

`shared/whatsapp.js` gained `serviceAddedMessage`, `serviceUrl` and `priceText`; the ticket message is unchanged.
The detail view returns `whatsappUrl` only for a `SERVICE_CREATED` request whose service is publicly visible and whose
contact data still exists. Message: the customer's name, the service name, the price (from integer halalas) and the
link `BASE_URL + /s/<slug>` (the existing setting; the slug must match the catalog slug pattern, so it cannot change
the path, add a query or a fragment). Every value is cleaned of control and bidi characters and clipped so the link is
never cut (≤ 500 characters, tested). The number is rebuilt from digits, the text percent-encoded: nothing typed by a
customer can change the host or the path. Never the phone or the description in the text.

Opening the link records nothing. A separate button "تم إرسال الرسالة" asks "هل أُرسلت الرسالة للعميل فعلاً؟" and
then posts `…/notified`: one conditional UPDATE (`SERVICE_CREATED`, not notified, not anonymized), audit
`service_request.customer_notified`; a repeat or a parallel click answers 200 with the first notification and
`alreadyNotified: true`.

### 7. Privacy and retention

- **Retention:** the hourly retention job anonymizes requests **24 months after they were sent, whatever their
  status** (`SERVICE_REQUEST_DATA_MONTHS`, reusing the ticket period of ADR-042). Blanked: name, phone, description,
  the internal reject reason (it may quote the customer), the idempotency data. Kept: reference, category, requested
  name, status, dates, the created service, the audit log.
- **Customer requests (ADR-055 script):** export and erase by ticket code + phone now also cover the service requests
  with that phone; a customer who never booked is verified with their request reference (`SR-…`) + phone, which
  covers their service requests only (no email, so no ticket). Service requests never block an erase (no money).
  The audit row names the code used.
- Logs: no customer field is ever logged; the honeypot log line has the request id only.

### 8. Required documents removed from the product (expand step)

> **Superseded by [ADR-067](0067-required-documents-as-information.md) on 2026-12-20:** the lists are shown again, as
> information only. The column stays and the contract step is cancelled. The text below is kept for history.

Removed: the editor input and its state, the `requiredDocsAr` key of the admin create/update schemas (`.strict()` now
refuses it), the service-page section and its CSS, the homepage and chat-widget wording, the field in the public
catalog, booking-options and chat repositories, and the assistant's document lists. The assistant now answers a
documents question with one fixed sentence ("لا نطلب رفع أي مستندات عبر الموقع…") and no list; generic words like
"أحتاج/need" no longer trigger it. The evaluation set was updated (5 cases), still 100 %.

**Database:** `required_docs_ar` is **kept** (ADR-050 expand/contract). Old rows stay readable by the previous release
during a rollback; new services store an empty list; nothing reads it. Contract step: drop the column in a later
release, after one release without readers. Seed data and the import data file were not edited (sample data only).
Services whose names contain "مستندات" (e.g. "تجهيز مستندات التأهيل") are untouched.

### 9. Client

- `/c/:slug`: the page ends with one button "خدمة أخرى / لم تجد الخدمة المطلوبة؟", after the last group; it stays when the
  search matches nothing or the category is empty. It toggles an in-place panel (disclosure: `aria-expanded`,
  `aria-controls`, focus moved to the form heading, then to the result) instead of a modal: no focus trap to get wrong
  on phones and screen readers. The form sends the category's slug, the four fields, the honeypot and an
  `Idempotency-Key`; Arabic client-side checks mirror the server limits; the success panel shows the reference.
- Admin: menu item "طلبات الخدمات الجديدة", `/admin/service-requests` (status tabs with counts, category filter),
  `/admin/service-requests/:id` (customer, actions, published service, WhatsApp and confirmation),
  `/admin/service-requests/:id/create-service` (the **same** `ServiceForm` as the catalog editor, pre-filled, only
  visible groups, the request's category first, posting to the request route).

## Pros

- One implementation of the catalog rules; the request flow cannot drift from the admin editor.
- Database-enforced integrity: a double conversion or a status without its columns is impossible, not just unlikely.
- Proven concurrency: 5 rounds × 3 admins converting the same request at once → exactly one service each round.
- No new dependency, no new configuration, no automatic WhatsApp, no customer account, no file upload.
- The public endpoint reveals nothing: an opaque reference, no ids, no phone, one answer for every bad category.

## Cons

- A published service is visible to everyone, including services that only one customer will ever want (owner's
  choice). The admin can deactivate it later in the catalog.
- The per-phone and duplicate checks are soft (two submissions at the same instant can both pass); the per-IP limit
  bounds it. An attacker with many IPs can still fill the queue with junk; the queue shows the count and nothing is
  published without an admin.
- Phone-only identity for privacy requests (see open decisions).
- The detail page and the create-service page each write a `contact_viewed` audit row on every load (the same GET);
  the log is honest but noisy.
- `required_docs_ar` lingers until the contract release.

## What can go wrong

- **Spam in the queue.** Mitigations above; if it happens, a CAPTCHA would need a new dependency and a privacy review
  (not added now).
- **Customer typed personal data into the description** (an ID number). It is shown to admins only, never logged, and
  blanked after 24 months or on request. The form hint tells customers not to.
- **Admin converts the wrong request or picks a bad price.** Normal catalog editing fixes the service; the link stays.
- **Deactivated service after conversion:** the WhatsApp action is hidden until it is visible again.
- **Rollback:** the previous release ignores the table and still reads `required_docs_ar` (kept); new services made by
  this release have an empty list there, so the old service page shows no documents section for them. Rolling the
  schema back is `DROP TABLE service_requests; DROP TYPE "ServiceRequestStatus", "ServiceRequestSource";`.

## Alternatives considered

- **Private quote per requester** (a hidden service or a one-off price for one phone): rejected by the owner (decision
  above); it would also need a second visibility rule in the public catalog.
- **Create the service through the existing `POST /admin/services`, then link with a second request:** two
  transactions, so a failure between them leaves an orphan service. Rejected.
- **A `serviceRequestId` field on `POST /admin/services`:** would make catalog-admin know about requests (a cycle).
  Rejected in favour of exporting the transaction-scoped function.
- **A modal dialog** for the form: more focus-management code and worse on small screens; the disclosure panel is
  simpler and equally accessible.
- **Category id in the public body:** the public catalog has no ids; exposing them only for this form would leak internal
  ids for nothing. The slug is already public and unique.
- **A button after every service group** (first version, 2026-12-18): repeated up to seven times on one page; the client
  asked for one. **A group select in the form:** asks the customer something they cannot know. Both rejected.
- **Drop `required_docs_ar` now:** breaks the previous release during a rollback (ADR-050). Deferred to the contract
  step.

## Open owner decisions (defaults in the code)

1. **Retention period of request contact data:** 24 months after sending (reuses the ticket rule). A shorter period
   (e.g. 6 months after the request is closed) would be more data-minimal: the phone is only needed until the customer
   is told. Lawyer to confirm with ADR-055's list.
2. **Identity for privacy requests:** phone alone links service requests to a customer (no email is collected). Two
   people sharing one phone are one requester. Default: accepted, like the tracking page's phone proof.
3. **Privacy notice:** still none on the site (ADR-055 decision 8); this form adds a new collection point (name,
   phone, description) to the list for the lawyer (`privacy-lawyer-notes.md`).
4. **Contract step** for `required_docs_ar`: in which release to drop it.
