# ADR-065: The client's service catalog, loaded by an idempotent import script

Date: 2026-12-13. Status: Accepted. Answers open decision OD-13 (real services and prices).

## Context

- The catalog held development samples (`prisma/seed-data.js`). On 2026-12-13 the client sent the real list: 91
  services in four sections (28 individuals, 29 establishments, 30 companies, 4 monthly packages), with names and
  prices only. One price is per unit ("150 ريال للعقد"), nine are monthly.
- Typing 91 services into the admin screen per environment is slow and error-prone; writing SQL by hand would skip
  the admin validation, the audit log and the catalog cache bump.

## Decision

1. **Data file** `server/scripts/catalog-data.js` (pure data, reviewed in pull requests; in `scripts/`, not `prisma/`,
   because the production image copies only `src/` and `scripts/`, found before the first server run): 4 categories, 17 groups,
   91 services. Display order = order in the file. Prices are riyal text, converted by the admin schema.
2. **Import script** `server/scripts/import-catalog.js --actor <admin email> [--apply]`; on the VPS
   `sudo ./ramz.sh import-catalog <admin email> [--apply]` (runs it inside the active app container):
   - Dry run by default; prints every create/update and a summary.
   - Every entry is checked with the **same zod schemas and booking-form rules** as the admin API before anything
     is written (`scripts/catalog-import.plan.js`, a pure planner with unit tests).
   - Writes only through `catalog-admin.service.js`: one transaction per row with its audit row, attributed to an
     active admin named by `--actor`. No direct table writes.
   - Matches by slug and writes only differing fields: a second run plans nothing (tested).
   - Never hides or deletes anything. Rows not in the file are listed for a person to handle in the admin screen.
   - An existing service keeps its booking form and required documents (an admin may have edited them); name,
     description, pricing, group, order and "active" follow the file. A pricing change that does not fit the stored
     form is refused with a clear message.
3. **Structure**: categories `individual` (existing), `business` (existing, renamed "خدمات المؤسسات"), `companies`
   and `packages` (new). Groups split each section into 2–7 topics so a customer does not scroll 30 items.
4. **Three development samples are reused** because they are the same service: `individual-government-appointments`
   (30 → 75 SAR), `business-commercial-registration` (150 → 500 SAR), `business-municipal-license` (now "إصدار رخصة
   بلدية", 120 → 400 SAR). Their URLs and old tickets stay valid (tickets keep their own price and name snapshots).
5. **Pricing models**: "توثيق عقود الموظفين" is `PER_UNIT` "للعقد" with a required "عدد العقود" field (1–200); the
   customer pays 150 × contracts. Items named "شهرياً" and the four packages are `MONTHLY` "شهريًا" (one month per
   booking, as today). All others are `FIXED` with one optional "تفاصيل إضافية" field.
6. **Descriptions were written by the developer** (the client sent none). They describe the help offered, promise no
   result or timeline the client did not state, and never ask for passwords or OTPs (ADR-013). The VIP package had no
   text; it got a neutral one. **The client should review them**; changes go in the file (then re-run) or the admin
   screen.
7. Home-page cards: taglines and icons for `companies` and `packages` added in `client/src/lib/categoryStyle.js`;
   the `business` tagline no longer says "and companies".

## Pros and cons

- Pros: reviewable data, same validation as the UI, audit trail, safe to re-run on every environment, dry run first.
- Cons: two places can now change the catalog (file and admin screen). After the first import the admin screen is the
  source of truth; re-running an old file would revert later screen edits of name, description, price or order. Rule:
  re-run only a file that was updated to match, and always read the dry run first.
- Not one transaction for the whole file: a failure leaves the earlier rows saved (each with audit). Re-running
  finishes the rest. A single transaction would hold locks on the catalog for the whole run and duplicate the
  service layer's transaction handling.
- The chat assistant's catalog cache is per process: a running app sees script changes after its cache lifetime
  (ADR-043), not instantly.

## What can go wrong later

- Same name in two sections ("التسجيل في منصة قوى" 70 SAR for establishments, 500 SAR for companies): customers may
  pick the wrong one. The section and group names make the difference visible; the client may want to rename them.
- "إدارة ومتابعة ملفات المنشأة شهرياً" (1,500) and "باقة المؤسسات الأساسية" (1,500) look alike; same for the
  companies' 3,000 and 5,000 monthly items and the packages. Kept as sent; flagged to the client.
- Prices do not say whether VAT or government fees are included. To confirm with the client and add to the
  descriptions if needed.
- The development samples not in the list (the student category, "إجراءات تجديد الإقامة", "باقة متابعة المعاملات
  الشهرية") stay visible until an admin hides them. Production should not have them if it was never seeded with
  samples; the dry run shows it either way.
