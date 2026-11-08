# ADR-014: Email notices for timed-out and refunded tickets (Resend)

- **Status:** Accepted, 2026-10-29. Provider chosen: Resend.
- **Context:** Manual WhatsApp (ADR-012) covers completed tickets only. A client whose ticket timed out and was refunded would otherwise learn nothing.
- **Decision:** The booking form requires an email address. When a ticket becomes `timed_out`, and again when the refund is confirmed, a row is written to an `email_outbox` table in the same transaction as the state change. A worker sends it through Resend. A booking confirmation with the ticket code is sent the same way. Messages are in Arabic and state ticket code, service, reason and refund amount, with a note that the bank may need several days.
- **Pros:** the client is always informed without staff effort; the outbox means no email is lost or sent twice if the server crashes; cheap and needs no template approval.
- **Cons:** one more required form field; deliverability needs the sending domain verified in Resend (SPF, DKIM) plus a DMARC record; the provider is a new dependency; clients may mistype the address.
- **What can go wrong:** emails land in spam or bounce and the client thinks the refund is missing. Mitigation: authenticated domain, bounce and complaint handling that flags admins, tracking page showing the same status.
- **Open check:** whether sending client names and emails to a provider possibly outside Saudi Arabia needs a line in the privacy notice (PDPL). Emails carry only name, ticket code, service and amount, never ID numbers or document details.
