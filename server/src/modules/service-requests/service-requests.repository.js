// @ts-check
import { prisma } from '../../database/prisma.js';

/** @typedef {import('../../database/types.js').Db} Db */

// Reads and writes of service requests (ADR-066). Two rules for every query here:
//  1. Explicit selects. The public side never sees an id, a phone or a description; the admin list never sees the
//     customer's name or phone (only the audited detail view does).
//  2. Every status change is ONE conditional UPDATE (`WHERE status IN (...)`) with the database clock, so a double
//     click, two tabs or two admins can never move a request twice. The caller reads the row again to answer.
// Raw SQL only through the tagged template (parameterized). Raw updates set updated_at themselves (@updatedAt is
// filled by Prisma's own create/update only).

// ---- public side ---------------------------------------------------------------------------------

// The group a customer clicked, only if it is publicly visible right now (group AND its category active, the same rule
// as the public catalog). Answers { id, nameAr } or null.
/** @param {string} slug @param {Db} [db] */
export function findActiveGroupBySlug(slug, db = prisma) {
  return db.serviceGroup.findFirst({
    where: { slug, active: true, category: { active: true } },
    select: { id: true, nameAr: true },
  });
}

/** @param {string} idempotencyKey @param {Db} [db] */
export function findByIdempotencyKey(idempotencyKey, db = prisma) {
  return db.serviceRequest.findUnique({
    where: { idempotencyKey },
    select: { publicRef: true, requestFingerprint: true },
  });
}

// Requests from this phone still waiting for the office, created in the last `hours` hours.
/** @param {string} customerPhone @param {number} hours @param {readonly string[]} statuses @param {Db} [db] */
export async function countOpenByPhone(customerPhone, hours, statuses, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT count(*)::int AS n FROM service_requests
    WHERE customer_phone = ${customerPhone}
      AND status::text = ANY(${statuses})
      AND created_at > now() - make_interval(hours => ${hours}::int)`;
  return /** @type {{ n: number }[]} */ (rows)[0].n;
}

// The same customer, the same group and the same requested name (case-insensitive), still waiting.
/** @param {{ customerPhone: string, serviceGroupId: number, requestedName: string, statuses: readonly string[] }} q @param {Db} [db] */
export async function hasOpenDuplicate(
  { customerPhone, serviceGroupId, requestedName, statuses },
  db = prisma,
) {
  const rows = await db.$queryRaw`
    SELECT 1 FROM service_requests
    WHERE customer_phone = ${customerPhone}
      AND service_group_id = ${serviceGroupId}
      AND lower(requested_name) = lower(${requestedName})
      AND status::text = ANY(${statuses})
    LIMIT 1`;
  return /** @type {unknown[]} */ (rows).length > 0;
}

// One statement, no transaction: ON CONFLICT DO NOTHING covers both unique columns (public_ref, idempotency_key), so a
// collision answers null instead of an error, and the caller decides (another reference, or a replay).
/**
 * @param {{ publicRef: string, serviceGroupId: number, customerName: string, customerPhone: string,
 *   requestedName: string, description: string, idempotencyKey: string, fingerprint: string }} data
 * @param {Db} [db]
 * @returns {Promise<{ publicRef: string, createdAt: Date } | null>}
 */
export async function insertRequest(data, db = prisma) {
  const rows = await db.$queryRaw`
    INSERT INTO service_requests (
      public_ref, service_group_id, customer_name, customer_phone, requested_name, description,
      status, source, idempotency_key, request_fingerprint, updated_at
    ) VALUES (
      ${data.publicRef}, ${data.serviceGroupId}, ${data.customerName}, ${data.customerPhone},
      ${data.requestedName}, ${data.description}, 'PENDING', 'WEBSITE', ${data.idempotencyKey}::uuid,
      ${data.fingerprint}, now()
    )
    ON CONFLICT DO NOTHING
    RETURNING public_ref AS "publicRef", created_at AS "createdAt"`;
  return /** @type {{ publicRef: string, createdAt: Date }[]} */ (rows)[0] ?? null;
}

// ---- admin side ----------------------------------------------------------------------------------

const listSelect = {
  id: true,
  publicRef: true,
  requestedName: true,
  status: true,
  createdAt: true,
  notifiedAt: true,
  serviceGroupId: true,
  serviceGroup: { select: { nameAr: true, category: { select: { nameAr: true } } } },
  createdService: { select: { slug: true, nameAr: true } },
};

/**
 * @param {{ status?: string, groupId?: number, take: number }} filter
 * @param {Db} [db]
 */
export function listRequests({ status, groupId, take }, db = prisma) {
  // Open requests are a queue: oldest first. Closed ones are history: newest first.
  const open = status === 'PENDING' || status === 'IN_REVIEW';
  return db.serviceRequest.findMany({
    where: {
      ...(status ? { status: /** @type {any} */ (status) } : {}),
      ...(groupId ? { serviceGroupId: groupId } : {}),
    },
    select: listSelect,
    orderBy: [{ createdAt: open ? 'asc' : 'desc' }, { id: open ? 'asc' : 'desc' }],
    take,
  });
}

/** @param {Db} [db] */
export function countByStatus(db = prisma) {
  return db.serviceRequest.groupBy({ by: ['status'], _count: { _all: true } });
}

const staffName = { select: { fullName: true } };

/** @param {number} id @param {Db} [db] */
export function findDetail(id, db = prisma) {
  return db.serviceRequest.findUnique({
    where: { id },
    select: {
      id: true,
      publicRef: true,
      status: true,
      source: true,
      customerName: true,
      customerPhone: true,
      requestedName: true,
      description: true,
      rejectReason: true,
      createdAt: true,
      reviewedAt: true,
      decidedAt: true,
      notifiedAt: true,
      anonymizedAt: true,
      serviceGroupId: true,
      serviceGroup: {
        select: {
          nameAr: true,
          active: true,
          category: { select: { nameAr: true, active: true } },
        },
      },
      createdService: {
        select: {
          id: true,
          slug: true,
          nameAr: true,
          pricingModel: true,
          priceHalalas: true,
          priceUnitLabel: true,
          active: true,
          serviceGroup: { select: { active: true, category: { select: { active: true } } } },
        },
      },
      reviewedBy: staffName,
      decidedBy: staffName,
      notifiedBy: staffName,
    },
  });
}

/** @param {number} id @param {Db} [db] */
export function findState(id, db = prisma) {
  return db.serviceRequest.findUnique({
    where: { id },
    select: {
      status: true,
      notifiedAt: true,
      anonymizedAt: true,
      notifiedBy: staffName,
    },
  });
}

// Row lock until the transaction ends, and the status AS OF the lock: under READ COMMITTED, a request that waited for
// another admin's lock sees that admin's committed status here (Postgres re-reads the row after the wait).
/** @param {number} id @param {Db} db @returns {Promise<{ status: string } | null>} */
export async function lockRequest(id, db) {
  const rows = await db.$queryRaw`
    SELECT status::text AS status FROM service_requests WHERE id = ${id} FOR UPDATE`;
  return /** @type {{ status: string }[]} */ (rows)[0] ?? null;
}

/** @param {number} id @param {number} actorId @param {Db} db @returns {Promise<number>} */
export function markInReview(id, actorId, db) {
  return db.$executeRaw`
    UPDATE service_requests
    SET status = 'IN_REVIEW', reviewed_at = now(), reviewed_by_id = ${actorId}, updated_at = now()
    WHERE id = ${id} AND status = 'PENDING'`;
}

/**
 * @param {number} id @param {number} actorId @param {string | null} reason @param {readonly string[]} from
 * @param {Db} db @returns {Promise<number>}
 */
export function reject(id, actorId, reason, from, db) {
  return db.$executeRaw`
    UPDATE service_requests
    SET status = 'REJECTED', decided_at = now(), decided_by_id = ${actorId}, reject_reason = ${reason},
        updated_at = now()
    WHERE id = ${id} AND status::text = ANY(${from})`;
}

/**
 * @param {number} id @param {number} serviceId @param {number} actorId @param {readonly string[]} from
 * @param {Db} db @returns {Promise<number>}
 */
export function linkCreatedService(id, serviceId, actorId, from, db) {
  return db.$executeRaw`
    UPDATE service_requests
    SET status = 'SERVICE_CREATED', created_service_id = ${serviceId}, decided_at = now(),
        decided_by_id = ${actorId}, updated_at = now()
    WHERE id = ${id} AND status::text = ANY(${from})`;
}

// Only a converted request whose contact data still exists, and only once.
/** @param {number} id @param {number} actorId @param {Db} db @returns {Promise<number>} */
export function markNotified(id, actorId, db) {
  return db.$executeRaw`
    UPDATE service_requests
    SET notified_at = now(), notified_by_id = ${actorId}, updated_at = now()
    WHERE id = ${id} AND status = 'SERVICE_CREATED' AND notified_at IS NULL AND anonymized_at IS NULL`;
}

// ---- privacy (ADR-055 + ADR-066) -----------------------------------------------------------------

// What "remove the customer's data" means for a request: name, phone, description, the internal reject reason (it may
// quote the customer) and the idempotency data. Kept: the reference, group, requested service name (it is catalog
// data: the service that was published from it), status, dates, the created service and who did what.

// Retention: requests created more than `months` months ago, whatever their status (a request nobody answered in two
// years is stale). Bounded batch, SKIP LOCKED, MATERIALIZED (see tickets.repository.js anonymizeClosed).
/** @param {{ months: number, limit: number }} options @param {Db} [db] @returns {Promise<number>} */
export function anonymizeOld({ months, limit }, db = prisma) {
  return db.$executeRaw`
    WITH batch AS MATERIALIZED (
      SELECT id FROM service_requests
      WHERE anonymized_at IS NULL
        AND created_at < now() - make_interval(months => ${months}::int)
      ORDER BY created_at
      LIMIT ${limit}::int
      FOR UPDATE SKIP LOCKED
    )
    UPDATE service_requests
    SET customer_name = '', customer_phone = '', description = '', reject_reason = NULL,
        idempotency_key = NULL, request_fingerprint = NULL, anonymized_at = now(), updated_at = now()
    WHERE id IN (SELECT id FROM batch) AND anonymized_at IS NULL`;
}

// A customer's privacy request: every request with this (normalized) phone that still holds data.
/** @param {string} customerPhone @param {Db} [db] */
export function findByPhone(customerPhone, db = prisma) {
  return db.serviceRequest.findMany({
    where: { customerPhone, anonymizedAt: null },
    select: {
      id: true,
      publicRef: true,
      status: true,
      customerName: true,
      customerPhone: true,
      requestedName: true,
      description: true,
      createdAt: true,
      serviceGroup: { select: { nameAr: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/** @param {number[]} ids @param {Db} db @returns {Promise<number>} */
export function anonymizeByIds(ids, db) {
  return db.$executeRaw`
    UPDATE service_requests
    SET customer_name = '', customer_phone = '', description = '', reject_reason = NULL,
        idempotency_key = NULL, request_fingerprint = NULL, anonymized_at = now(), updated_at = now()
    WHERE id = ANY(${ids}) AND anonymized_at IS NULL`;
}

// The request a privacy request names by its reference, with the phone that must match.
/** @param {string} publicRef @param {string} customerPhone @param {Db} [db] */
export function findByRefAndPhone(publicRef, customerPhone, db = prisma) {
  return db.serviceRequest.findFirst({
    where: { publicRef, customerPhone, anonymizedAt: null },
    select: { customerPhone: true },
  });
}
