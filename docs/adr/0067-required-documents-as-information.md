# ADR-067: Required documents are back, as information only

- **Status:** Accepted, 2026-12-20 (branch `feat/required-documents`). **Supersedes section 8 of ADR-066** (the rest of
  ADR-066 stays). Related: ADR-013 (no credentials), ADR-024 (form builder), ADR-043 (assistant), ADR-050
  (expand/contract), ADR-065 (catalog import).

## Context

On 2026-12-18 (ADR-066 section 8) required documents were removed from the product, because the site does not collect
documents. On 2026-12-20 the client asked for the opposite on the page itself: research المستندات المطلوبة online for
every service and show each list in its own service.

The two wishes do not conflict once "show" and "collect" are separated. This record brings back **showing**; nothing
is collected.

## Decision

### 1. Information, never collection

The list tells the customer what to prepare. There is no upload, no file storage and no new personal data. The service
page and the assistant say so: "القائمة إرشادية وقد تختلف حسب حالتك ومتطلبات الجهة الرسمية. لا نطلب رفع أي مستندات…".

### 2. No migration

ADR-066 kept the column `services.required_docs_ar` (expand/contract), so the field only needed its readers and writers
back. The planned contract step (dropping the column) is **cancelled**.

Restored: the admin create/update schemas, the admin editor (and the same editor when a service is created from a
customer request), the public `GET /services/:slug`, the service page, the assistant. Not restored: the field in the
booking-options query, which nothing uses.

### 3. The lists live in `server/scripts/catalog-documents.js`

One entry per slug: `{ basis, source, docs }`. `catalog-data.js` joins `docs` to the services by slug. A test requires
an entry for each of the 91 services and none for anything else.

`basis` records how far a list can be trusted. It is not stored in the database and not shown to customers:

| Basis      | Services | Meaning                                                                                                     |
| ---------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| `OFFICIAL` | 21       | The authority's own service page was read on 2026-12-20 and the list follows it                             |
| `PARTIAL`  | 48       | Official text covers part of it (or only an excerpt was readable); the rest is news, guides, usual practice |
| `OFFICE`   | 22       | No authority publishes a list (CV, letters, design, follow-up, packages): our own suggestion                |

### 4. Sources

| Authority                                 | Used for                                       | What was read                                              |
| ----------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------- |
| Ministry of Commerce (`mc.gov.sa`)        | registers, trade name, formation, amendments   | Service pages 1, 2, 15, 37, 38, 40, 52, 70, 82, 94, 99     |
| Human Resources (`hrsd.gov.sa`)           | establishment file, contracts, transfer, wages | Service pages, including each "المستندات المطلوبة" section |
| Balady (`balady.gov.sa`)                  | municipal license                              | Issue page; renewal from an excerpt                        |
| ZATCA (`zatca.gov.sa`)                    | VAT, zakat, returns                            | Pages 001, 004 and 051; they list conditions, few papers   |
| Ministry of Education (`moe.gov.sa`)      | university admission                           | Unified admission page                                     |
| GOSI, GOV.SA, Qiwa, Ministry of Finance   | GOSI file, work permits, visas, tenders        | Excerpts only: the pages could not be read directly        |
| Absher, passports, traffic, Sakani, subul | residency, visas, licenses, housing, address   | Mostly news and guides: no readable official list          |

**Important finding:** for several services (worker transfer, profession change, visas) the authority says the service
is fully automated and needs **no documents**. There the list holds the data and conditions the office needs to submit
the request, not papers the authority asks for.

### 5. Validation

- At most 15 items of 120 characters, plain text (no control characters), `.strict()` bodies.
- **New:** an item that asks for a password, a verification code, or an Absher, Nafath or Qiwa login is refused with
  `credential_field_not_allowed`. It is the same check the booking form uses (ADR-013). A published line such as
  "كلمة مرور أبشر" would teach customers to hand over credentials and break a core rule of the platform.
- React renders each item as text.

### 6. Import: fill empty lists only

`import-catalog.js` writes a list to an existing service only while its stored list is **empty**. A stored list that
differs from the file is kept and printed ("Documents differ from the file, kept as stored").

### 7. Assistant

A documents question lists the documents of the service, plus the note once. Without a service it asks which one. The
list is not added to price or general questions: it can hold 12 lines. The narrow word list of ADR-066 stays, so
"أحتاج تجديد الإقامة" is not answered with papers.

## Pros

- The customer arrives prepared: fewer calls, fewer orders stuck while the 24-hour deadline runs.
- No migration, no new dependency, no new personal data.
- Every list can be traced to a source and a date, and the weak ones are marked.
- The admin can edit any list in the editor without a release.

## Cons

- Regulations change and the site does not notice. Somebody has to own the review.
- Most lists (70 of 91) are not a straight copy of an official page.
- The lists live in two places after the import: the file and the database. The database wins.
- Sources and basis are visible to developers only, not in the admin screen.

## What can go wrong

- **An outdated or wrong list** sends a customer for a paper that is not needed, or misses one. Mitigation: the note on
  the page, the review below, the admin editor. The client should approve the lists before release.
- **Old sample lists come back.** Rows that still hold a list from before ADR-066 show it again, and the import does not
  replace it. Read the "kept as stored" line of the dry run and fix those services in the editor.
- **An admin empties a list on purpose**, then the import runs again: it is filled again. Accepted: it needs a person
  to run the import, and the dry run shows the line.
- **Customers send papers by WhatsApp or email.** The list makes that more likely. Those copies are outside this system
  and its retention rules (ADR-055); the office needs its own rule for them.
- **Rollback:** the previous release ignores the field. Nothing to undo.

## Alternatives considered

- **Write the lists by hand in the admin screen:** 91 services, no review, no record of sources. Rejected.
- **Upload of documents on the site:** identity papers would need storage, encryption, malware scanning, access control
  and a legal basis under the PDPL. Not asked for. Rejected.
- **The import always overwrites:** would destroy the client's corrections. Rejected.
- **Show the source link to customers:** many sources are partial, so a link would give false confidence. Rejected for now.

## Open owner decisions

1. **Approve the lists**, starting with the 48 `PARTIAL` ones and the 22 `OFFICE` ones.
2. **Who reviews them, and how often.** Suggested: every 6 months, and whenever an authority announces a change.
3. **How the customer hands the papers over** (branch visit, WhatsApp), and how long the office keeps the copies.
