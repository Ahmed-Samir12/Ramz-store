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
  workingHours: true,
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
