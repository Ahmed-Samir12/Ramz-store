# ADR-025: Booking idempotency key on tickets

- **Status:** Proposed. No migration is approved or applied.
- **Context:** A customer may submit a booking, lose the network response, and retry. Without idempotency, the server may create two unpaid tickets for the same action.
- **Decision proposed:** Add a nullable UUID `idempotency_key` column to `tickets` and a unique index. New booking requests send the key in an `Idempotency-Key` header. Existing tickets keep NULL, so this does not require backfilling old records.
- **No Customer table:** customer information remains in the existing ticket snapshots.

## Proposed behavior

1. The client generates one UUID for a booking attempt.
2. The client reuses that UUID for retries of the same attempt.
3. The server validates the UUID and attempts to create the ticket with that key.
4. If the unique key already exists, the server loads the original ticket.
5. If the original request matches, return its original public code.
6. If the same key is reused for a different request, return `409 IDEMPOTENCY_KEY_REUSED`.
7. Ticket creation and the `ticket_created` event remain in one transaction.

## Proposed schema change

Add to `Ticket`:

- `idempotencyKey String? @unique @map("idempotency_key") @db.Uuid`

A nullable unique column allows existing tickets to remain unchanged while preventing two new tickets from sharing one key.

## Pros

- Retries after timeouts do not create duplicate tickets.
- The database unique index is the final concurrency guarantee.
- No customer table or customer-account workflow is introduced.
- The key lives with the ticket and follows its lifecycle.

## Cons

- Requires a database migration.
- The client must preserve the key across retries.
- The server must distinguish a valid retry from reuse of the same key for different input.

## Risks

- A client that generates a new key for every retry defeats idempotency.
- Returning the existing ticket without checking request equivalence could return the wrong booking.
- A unique index alone is insufficient unless the conflict path loads and verifies the original request.

## Approval required

Do not add the Prisma field, migration, request header, or client key handling until the owner approves this ADR.
