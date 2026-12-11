import { prisma } from '../../database/prisma.js';

const serviceSelect = {
  id: true,
  slug: true,
  nameAr: true,
  descriptionAr: true,
  pricingModel: true,
  priceHalalas: true,
  priceUnitLabel: true,
  requiredDocsAr: true,
  formSchema: true,
};

const branchSelect = {
  id: true,
  nameAr: true,
  addressAr: true,
  weeklyHours: true,
  legacyWorkingHours: true,
};

export function findBookableServiceBySlug(slug, db = prisma) {
  return db.service.findFirst({
    where: {
      slug,
      active: true,
      serviceGroup: {
        active: true,
        category: {
          active: true,
        },
      },
    },
    select: {
      ...serviceSelect,
      serviceGroup: {
        select: {
          nameAr: true,
          category: {
            select: {
              slug: true,
              nameAr: true,
            },
          },
        },
      },
    },
  });
}

export function listActiveBranches(db = prisma) {
  return db.branch.findMany({
    where: { active: true },
    select: branchSelect,
    orderBy: [{ id: 'asc' }],
  });
}

// Coordinate with catalog-admin's branch deactivation lock (ADR-023): catalog-admin takes FOR UPDATE on the branch
// row, we take FOR SHARE, so "deactivate" and "book" can never interleave. Returns { id, nameAr } or null when the
// branch does not exist or is inactive.
export async function lockActiveBranch(branchId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT id, name_ar AS "nameAr"
    FROM branches
    WHERE id = ${branchId}
      AND active = TRUE
    FOR SHARE
  `;

  return rows[0] ?? null;
}

// ON CONFLICT DO NOTHING (no exception, so the transaction stays usable) covers BOTH unique indexes that can
// collide: public_code (the random code was already taken) and idempotency_key (the same form was sent twice at
// once). Returns the new row, or null when nothing was inserted; the caller then looks the key up to tell the two
// cases apart. Raw SQL on purpose: a P2002 inside an interactive transaction aborts it, and with the pg adapter the
// error does not say which index was hit (meta.target is undefined).
export async function insertTicket(ticket, db = prisma) {
  const rows = await db.$queryRaw`
    INSERT INTO tickets (
      public_code, service_id, service_name_snapshot, price_halalas, branch_id,
      customer_name, customer_phone, customer_email, status, details,
      pricing_model_snapshot, unit_price_halalas, quantity, price_unit_label_snapshot,
      idempotency_key, request_fingerprint
    ) VALUES (
      ${ticket.publicCode}, ${ticket.serviceId}, ${ticket.serviceName}, ${ticket.totalHalalas}, ${ticket.branchId},
      ${ticket.customerName}, ${ticket.customerPhone}, ${ticket.customerEmail}, 'UNPAID'::"TicketStatus",
      ${JSON.stringify(ticket.details)}::jsonb,
      ${ticket.pricingModel}::"ServicePricingModel", ${ticket.unitPriceHalalas}, ${ticket.quantity},
      ${ticket.priceUnitLabel}, ${ticket.idempotencyKey}::uuid, ${ticket.fingerprint}
    )
    ON CONFLICT DO NOTHING
    RETURNING id, created_at AS "createdAt"
  `;

  return rows[0] ?? null;
}

export function createTicketEvent(data, db = prisma) {
  return db.ticketEvent.create({ data });
}

// What the customer may see, plus the fingerprint (the service removes it before anything is sent).
export async function findByIdempotencyKey(key, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT t.public_code AS "publicCode", t.status::text AS status,
           t.service_name_snapshot AS "serviceName", b.name_ar AS "branchName",
           t.pricing_model_snapshot::text AS "pricingModel", t.price_unit_label_snapshot AS "priceUnitLabel",
           t.unit_price_halalas AS "unitPriceHalalas", t.quantity, t.price_halalas AS "totalHalalas",
           t.created_at AS "createdAt", t.request_fingerprint AS fingerprint
    FROM tickets t
    JOIN branches b ON b.id = t.branch_id
    WHERE t.idempotency_key = ${key}::uuid
  `;

  return rows[0] ?? null;
}

// How many UNPAID tickets this phone number created inside the window (the database clock decides "now").
// Uses the partial index tickets_unpaid_created_idx: only recent unpaid tickets are read, and the expiry job keeps
// that set small.
export async function countRecentUnpaidByPhone(phone, windowMinutes, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT count(*)::int AS count
    FROM tickets
    WHERE status = 'UNPAID'::"TicketStatus"
      AND customer_phone = ${phone}
      AND created_at > now() - (${windowMinutes}::int * interval '1 minute')
  `;

  return rows[0].count;
}

// Tickets the batch cancel must NOT decide alone: UNPAID, past the window AND the payment grace, with a PENDING payment
// that already has a gateway id (the customer submitted a card). The service asks Moyasar about each of those payments
// first (B4, ADR-038). One row per payment; the ticket limit keeps a run bounded after an outage.
export function listTicketsAwaitingGateway({ windowMinutes, graceMinutes, limit }, db = prisma) {
  return db.$queryRaw`
    SELECT p.ticket_id AS "ticketId", p.gateway_id AS "gatewayId"
    FROM payments p
    WHERE p.status = 'PENDING'::"PaymentStatus"
      AND p.gateway_id IS NOT NULL
      AND p.ticket_id IN (
        SELECT t.id
        FROM tickets t
        WHERE t.status = 'UNPAID'::"TicketStatus"
          AND t.created_at < now() - ((${windowMinutes}::int + ${graceMinutes}::int) * interval '1 minute')
          AND EXISTS (
            SELECT 1 FROM payments q
            WHERE q.ticket_id = t.id AND q.status = 'PENDING'::"PaymentStatus" AND q.gateway_id IS NOT NULL
          )
        ORDER BY t.created_at
        LIMIT ${limit}::int
      )
    ORDER BY p.ticket_id, p.created_at
  `;
}

// Cancels UNPAID tickets older than the window, in ONE statement so it is atomic:
//   1. the tickets become CANCELLED (the status check is repeated by the UPDATE, so a ticket that was just paid is
//      never cancelled: the payment code uses the same "WHERE status = 'UNPAID'" rule and exactly one of the two wins),
//   2. their PENDING payments WITHOUT a gateway id become FAILED (T3.6): such a payment never reached Moyasar, so
//      nothing can have been charged. A payment WITH a gateway id is never failed here: only Moyasar's answer ends it
//      (settle), so a late success is still found by reconciliation and refunded (B4, ADR-038),
//   3. one `ticket_expired` event per ticket (actor SYSTEM).
// A ticket with a PENDING payment that has a gateway id is cancelled only when it is past window + grace AND its id is
// in `askedTicketIds`: the tickets whose payments Moyasar was asked about in this run and did not report as paid.
// FOR UPDATE SKIP LOCKED: two app instances running this at once never cancel the same ticket twice and never wait
// for each other. The batch is picked ONCE, in a CTE (review, ADR-042): `WHERE id IN (SELECT … LIMIT n FOR UPDATE SKIP
// LOCKED)` may be run more than once by the planner and then cancel more than `batchSize` tickets (seen in the
// retention job). The UPDATE re-checks UNPAID on the locked row. Returns how many tickets were cancelled.
export async function cancelExpiredUnpaid(
  { windowMinutes, batchSize, graceMinutes = 0, askedTicketIds = [] },
  db = prisma,
) {
  const rows = await db.$queryRaw`
    WITH batch AS MATERIALIZED (
      SELECT t.id
      FROM tickets t
      WHERE t.status = 'UNPAID'::"TicketStatus"
        AND t.created_at < now() - (${windowMinutes}::int * interval '1 minute')
        AND (
          NOT EXISTS (
            SELECT 1 FROM payments p
            WHERE p.ticket_id = t.id
              AND p.status = 'PENDING'::"PaymentStatus"
              AND p.gateway_id IS NOT NULL
          )
          OR (
            t.created_at < now() - ((${windowMinutes}::int + ${graceMinutes}::int) * interval '1 minute')
            AND t.id = ANY(${askedTicketIds}::int[])
          )
        )
      ORDER BY t.created_at
      LIMIT ${batchSize}::int
      FOR UPDATE OF t SKIP LOCKED
    ),
    expired AS (
      UPDATE tickets
      SET status = 'CANCELLED'::"TicketStatus"
      WHERE id IN (SELECT id FROM batch)
        AND status = 'UNPAID'::"TicketStatus"
      RETURNING id
    ),
    failed_payments AS (
      UPDATE payments
      SET status = 'FAILED'::"PaymentStatus"
      WHERE ticket_id IN (SELECT id FROM expired)
        AND status = 'PENDING'::"PaymentStatus"
        AND gateway_id IS NULL
      RETURNING id
    ),
    events AS (
      INSERT INTO ticket_events (ticket_id, type, actor_type, data)
      SELECT id, 'ticket_expired', 'SYSTEM', jsonb_build_object('afterMinutes', ${windowMinutes}::int)
      FROM expired
      RETURNING id
    )
    SELECT (SELECT count(*) FROM expired)::int AS cancelled
  `;

  return rows[0].cancelled;
}
