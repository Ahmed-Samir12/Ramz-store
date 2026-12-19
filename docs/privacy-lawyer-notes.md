# Privacy: notes for the lawyer (T8.4)

**Not legal advice.** The site has **no privacy page and no notice on the booking form**: the owner removed the
draft on 2026-12-09 (ADR-055). The procedures in ADR-055 are an engineer's draft. A qualified Saudi lawyer should
review them, and decide whether a notice is required, before launch. This page lists what the system does today, so
the review starts from facts, and the questions we could not answer.

## What the system does (facts, 2026-12-09)

| Data                                                                                  | Where                                               | How long                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Name, phone, email, form answers of a booking                                         | Postgres on the VPS                                 | Removed 24 months after the booking, once it is closed (completed, refunded or cancelled); earlier on request                                                                                                |
| Same for monthly package agreements                                                   | Postgres                                            | Removed 24 months after the agreement ended                                                                                                                                                                  |
| Service requests (ADR-066): name, mobile, description of a service not in the catalog | Postgres                                            | Removed 24 months after the request was sent, whatever its status; earlier on request (ticket code or SR reference + phone). Proposal: a shorter period, the phone is only needed until the customer is told |
| Email address and content of emails sent                                              | Postgres; Resend (US) sends them                    | Cleared after 30 days; Resend keeps its own logs (their policy)                                                                                                                                              |
| Payment status, amounts, refunds, ticket number, service                              | Postgres                                            | Kept without name or phone (period to confirm)                                                                                                                                                               |
| Card details                                                                          | Moyasar only (we never see them)                    | Moyasar's policy                                                                                                                                                                                             |
| Who-did-what audit log (staff actions)                                                | Postgres                                            | Kept                                                                                                                                                                                                         |
| Encrypted backups (all of the above)                                                  | Off-site bucket (provider and country to be chosen) | Up to 93 days                                                                                                                                                                                                |
| Technical logs                                                                        | VPS                                                 | Customer data is not logged by design; phone, email and form-answer fields are redacted if one slips in                                                                                                      |
| Cookies                                                                               | Browser                                             | Session cookie and CSRF cookie only, no analytics or third-party cookies                                                                                                                                     |

Requests: a customer proves identity with the ticket code plus the phone used; an admin exports (JSON) or erases
(personal fields blanked, money records kept); refused while a booking is open or money is moving. Each request is
audited.

## Questions for the review

1. **Is a privacy notice required** before collecting a booking's data, and what must it say? (The removed draft
   covered: data collected, purposes, processors, retention periods, cookies, rights and contact.)
2. **Legal basis** for each purpose (contract performance vs consent).
3. **Transfers outside the Kingdom:** Resend (US), the hosting country, the backup bucket.
   What is required (adequacy, safeguards, a risk assessment, notice wording)?
4. **Breach notification:** to whom (SDAIA) and within what time; what must be told to customers.
5. **DPO and records of processing:** does a business of this size need them?
6. **Retention of money records:** how long must ticket number, amount and payment records be kept, and must they keep
   the customer's name for that period (accounting, tax, Moyasar disputes)? This decides whether "erase" may blank the
   name on paid tickets.
7. **Identity check** for requests (code plus phone): enough? What if the customer lost the code?
8. **Response time** for a customer request, and whether a refusal (open booking) must be explained in writing.
9. **Children:** may minors book (student services)? Does that need a guardian's consent?
10. **Registration with SDAIA** or other filings before launch.
