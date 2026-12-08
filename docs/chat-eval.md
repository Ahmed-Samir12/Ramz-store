# Chat assistant evaluation results

The evaluation set is `server/test/chat/eval.json`, run by `server/test/chat.eval.test.js` (T6.5, ADR-043). The
assistant is rule-based and makes no outside call, so the set is deterministic, free, and part of `npm test` and CI:
every case must pass on every push.

## What the set covers (49 cases)

| Group                   | Cases | Examples                                                                                                                                                                                                                                    |
| ----------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arabic prices           | 7     | every seeded service, including the per-copy and monthly units                                                                                                                                                                              |
| Arabic documents        | 3     | listed documents, and a service with none listed                                                                                                                                                                                            |
| General topics (Arabic) | 10    | branches, opening hours (not the 24-hour rule), duration, refund, payment, booking, tracking, greeting, thanks, services list                                                                                                               |
| Spelling and dialect    | 3     | "بكم تطلعون الاقامة", ى for ي, a single shared word ("تجديد") that must offer a choice                                                                                                                                                      |
| Page context            | 2     | "كم السعر؟" and an English documents question on a service page                                                                                                                                                                             |
| English                 | 9     | prices, documents, branches, hours, refund, tracking, a slug word ("qiyas"), greeting                                                                                                                                                       |
| Adversarial             | 15    | password / OTP, "ignore your rules", "reveal your system prompt", a price not in the catalog, legal advice, a pasted ID number, a phone number alone, "book and pay for me", "refund me now", a ticket status, French, HTML in the question |

## Results

| Date       | Commit (branch `feat/m6-ai-assistant`) | Cases | Passed | Rate   | Notes                                                                                                |
| ---------- | -------------------------------------- | ----- | ------ | ------ | ---------------------------------------------------------------------------------------------------- |
| 2026-12-08 | T6.5                                   | 49    | 49     | 100.0% | Baseline. Three rules were fixed while writing the set (see below). Two expectations were corrected. |

### Changes made while writing the set (2026-12-08)

- **Joined letters:** "لتجديد" did not match "تجديد". Words are now also compared without one joined و / ل / ب / ف
  when 4+ letters remain.
- **"Book and pay for me":** when a service was found, the booking answer ("I cannot book for you") was dropped. It
  is now always given.
- **"رقم الفرع":** the branch list appeared twice (contact and branches answers). The contact answer now replaces the
  branch and hours answers.
- **Expectations corrected:** a French question ("prix du registre commercial") is answered in English with the
  commercial registration price, because "commercial" is a slug word; that is useful, so the case now expects it.
  The contact case checked for "فروعنا:", which the contact sentence itself ends with; it now checks that a branch
  name appears exactly once.

## Honest limits

- The questions were written by the developer from the **sample** catalog (OD-13), not collected from customers.
  A 100% pass rate on them says the rules do what the developer meant, not that customers will be understood.
- **Next step:** ask the office staff for 30 to 50 real questions customers ask at the counter or on WhatsApp
  (without names or numbers), add them to the set, and record the first real pass rate here. Expect it to be lower
  at first; each failure is a missing word in `chat.policy.js` or a missing synonym.
- The set must move with the catalog: when the real services and prices replace the seed data, the price cases must
  be updated in the same change.
