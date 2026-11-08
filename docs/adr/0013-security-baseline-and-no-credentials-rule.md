# ADR-013: Security baseline and the no-credentials rule

- **Status:** Accepted, 2026-10-28. Baseline implemented in M0 (see [../security.md](../security.md)).
- **Decision:** The system never asks for or stores Absher, Qiwa, Nafath or any government passwords or OTPs, and no form may contain such fields. Baseline: argon2id password hashing, login throttling, role checks in middleware and ownership checks in services, parameterized queries only, Helmet with a nonce CSP, CSRF protection, secrets only in environment variables (validated at startup), audit log of staff actions, PII redaction in logs, dependency audit in CI.
- **Pros:** removes the highest-impact liability for the office.
- **Cons:** some clients will still try to type credentials into free-text fields. Mitigation: warning text on forms and length caps on free text.
