# ADR-011: Guest checkout and non-guessable ticket codes

- **Status:** Accepted, 2026-10-28. Amended 2026-10-29 (email added).
- **Decision:** No customer accounts. Name, phone and email are captured on the booking form. Ticket codes are random (8 characters from an unambiguous alphabet), never sequential. Tracking requires code plus phone; both lookups are rate limited.
- **Pros:** fastest booking, no customer passwords to protect.
- **Cons:** no purchase history; phone numbers and emails are unverified in v1.
- **What can go wrong:** enumeration of tickets, or a typo sending a message to the wrong person. Mitigation: rate limits, format validation, confirming the number on the form, optional OTP later.
