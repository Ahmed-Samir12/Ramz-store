// Customer service requests (ADR-066). A customer asks for a service that is not in the catalog; an admin reviews it,
// may publish a new service from it, and tells the customer on WhatsApp by hand. This is NOT a booking: nothing here
// creates a ticket, a payment or a payment intent. Once the service exists, the customer books it the normal way.
//
// Never logged: the customer's name, phone, requested name or description. Errors carry codes only.
import { createHash } from 'node:crypto';
import { config } from '../../config.js';
import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { normalizeSaudiMobile } from '../../shared/phone.js';
import {
  buildWhatsAppLink,
  priceText,
  serviceAddedMessage,
  serviceUrl,
} from '../../shared/whatsapp.js';
// The catalog rules (group check, booking-form rules, audit row, slug uniqueness) live in catalog-admin only. This
// module calls them inside its own transaction; catalog-admin never imports this module (module-boundaries test).
import {
  catalogWriteCommitted,
  createServiceInTransaction,
  slugConflict,
} from '../catalog-admin/catalog-admin.service.js';
import {
  ADMIN_LIST_SIZE,
  DECIDABLE_STATUSES,
  MAX_OPEN_PER_PHONE,
  MAX_REF_ATTEMPTS,
  OPEN_PER_PHONE_WINDOW_HOURS,
  OPEN_STATUSES,
} from './service-requests.policy.js';
import { generateRequestRef } from './service-requests.reference.js';
import * as repo from './service-requests.repository.js';

const issue = (path, message) => ({ location: 'body', path, code: 'custom', message });

const closed = () => new ConflictError('The request is already closed', 'SERVICE_REQUEST_CLOSED');

// ---- public submission ---------------------------------------------------------------------------

// Same normalized request -> same fingerprint (a hash: nothing readable is stored in it).
export function fingerprintOf(input, customerPhone) {
  const body = [
    input.groupSlug,
    input.fullName,
    customerPhone,
    input.requestedName,
    input.description,
  ];
  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
}

function replay(existing, fingerprint) {
  if (existing.requestFingerprint !== fingerprint) {
    throw new ConflictError(
      'Idempotency key was used for a different request',
      'IDEMPOTENCY_CONFLICT',
    );
  }
  return { reference: existing.publicRef, created: false };
}

// `input` is validated (service-requests.schemas.js); `idempotencyKey` comes from the header (booking's rule).
// Answers { reference, created }. The reference is the only thing the customer ever gets back.
export async function submitRequest(input, idempotencyKey) {
  // The server normalizes the phone; the browser's own check is only for convenience.
  const customerPhone = normalizeSaudiMobile(input.phone);
  if (!customerPhone) throw new ValidationError([issue('phone', 'invalid_saudi_mobile')]);
  const fingerprint = fingerprintOf(input, customerPhone);

  // A retry of a request that already worked gets the same reference, even if the group was switched off since.
  const earlier = await repo.findByIdempotencyKey(idempotencyKey);
  if (earlier) return replay(earlier, fingerprint);

  // The group comes from the page the customer was on, and must be publicly visible NOW. A made-up or hidden slug gets
  // the same answer as an unknown one.
  const group = await repo.findActiveGroupBySlug(input.groupSlug);
  if (!group) throw new ValidationError([issue('groupSlug', 'invalid_group')]);

  const statuses = [...OPEN_STATUSES];
  const open = await repo.countOpenByPhone(customerPhone, OPEN_PER_PHONE_WINDOW_HOURS, statuses);
  if (open >= MAX_OPEN_PER_PHONE) {
    throw new AppError('Too many open service requests for this phone number', {
      status: 429,
      code: 'TOO_MANY_SERVICE_REQUESTS',
      expose: true,
    });
  }
  const duplicate = await repo.hasOpenDuplicate({
    customerPhone,
    serviceGroupId: group.id,
    requestedName: input.requestedName,
    statuses,
  });
  if (duplicate) {
    throw new ConflictError('The same request is already waiting', 'DUPLICATE_SERVICE_REQUEST');
  }

  for (let attempt = 1; attempt <= MAX_REF_ATTEMPTS; attempt += 1) {
    const row = await repo.insertRequest({
      publicRef: generateRequestRef(),
      serviceGroupId: group.id,
      customerName: input.fullName,
      customerPhone,
      requestedName: input.requestedName,
      description: input.description,
      idempotencyKey,
      fingerprint,
    });
    if (row) return { reference: row.publicRef, created: true };
    // Nothing inserted: the same form won a race (replay it), or the random reference was taken (try another).
    const raced = await repo.findByIdempotencyKey(idempotencyKey);
    if (raced) return replay(raced, fingerprint);
  }
  throw new AppError('Could not generate a unique reference', {
    status: 503,
    code: 'REFERENCE_UNAVAILABLE',
  });
}

// ---- admin: read ---------------------------------------------------------------------------------

const iso = (date) => (date ? date.toISOString() : null);

export async function listRequests({ status, groupId }) {
  const [rows, counts] = await Promise.all([
    repo.listRequests({ status, groupId, take: ADMIN_LIST_SIZE }),
    repo.countByStatus(),
  ]);
  const byStatus = { PENDING: 0, IN_REVIEW: 0, SERVICE_CREATED: 0, REJECTED: 0 };
  for (const row of counts) byStatus[row.status] = row._count._all;
  return {
    // No customer name or phone in the list: those are in the audited detail view only.
    requests: rows.map((r) => ({
      id: r.id,
      reference: r.publicRef,
      requestedName: r.requestedName,
      status: r.status,
      groupId: r.serviceGroupId,
      groupName: r.serviceGroup.nameAr,
      categoryName: r.serviceGroup.category.nameAr,
      createdAt: iso(r.createdAt),
      notifiedAt: iso(r.notifiedAt),
      createdService: r.createdService
        ? { slug: r.createdService.slug, nameAr: r.createdService.nameAr }
        : null,
    })),
    counts: byStatus,
  };
}

const publiclyVisible = (service) =>
  Boolean(service?.active && service.serviceGroup.active && service.serviceGroup.category.active);

// The prepared WhatsApp link (ADR-012 manual model): only for a converted request whose service is publicly visible and
// whose contact data still exists. The URL is built from BASE_URL and the stored slug, never from customer text.
function whatsAppFor(row) {
  const service = row.createdService;
  if (row.status !== 'SERVICE_CREATED' || !service || row.anonymizedAt) return null;
  if (!publiclyVisible(service)) return null;
  const url = serviceUrl(config.baseUrl, service.slug);
  if (!url) return null;
  return buildWhatsAppLink({
    phone: row.customerPhone,
    message: serviceAddedMessage({
      customerName: row.customerName,
      serviceName: service.nameAr,
      priceText: priceText(service),
      serviceUrl: url,
    }),
  });
}

function detailView(row) {
  const service = row.createdService;
  return {
    id: row.id,
    reference: row.publicRef,
    status: row.status,
    source: row.source,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    requestedName: row.requestedName,
    description: row.description,
    rejectReason: row.rejectReason,
    groupId: row.serviceGroupId,
    groupName: row.serviceGroup.nameAr,
    categoryName: row.serviceGroup.category.nameAr,
    groupActive: row.serviceGroup.active && row.serviceGroup.category.active,
    createdAt: iso(row.createdAt),
    reviewedAt: iso(row.reviewedAt),
    reviewedBy: row.reviewedBy?.fullName ?? null,
    decidedAt: iso(row.decidedAt),
    decidedBy: row.decidedBy?.fullName ?? null,
    notifiedAt: iso(row.notifiedAt),
    notifiedBy: row.notifiedBy?.fullName ?? null,
    anonymized: row.anonymizedAt !== null,
    createdService: service
      ? {
          id: service.id,
          slug: service.slug,
          nameAr: service.nameAr,
          pricingModel: service.pricingModel,
          priceHalalas: service.priceHalalas,
          priceUnitLabel: service.priceUnitLabel,
          publiclyVisible: publiclyVisible(service),
          url: serviceUrl(config.baseUrl, service.slug),
        }
      : null,
    whatsappUrl: whatsAppFor(row),
  };
}

// The detail shows the customer's name and phone, so every view is audited in the same transaction (ADR-039 practice:
// `ticket.contact_viewed`). An anonymized request has nothing personal left and writes no row.
export function getRequest(id, actorId) {
  return runInTransaction(async (tx) => {
    const row = await repo.findDetail(id, tx);
    if (!row) throw new NotFoundError();
    if (!row.anonymizedAt) {
      await recordAudit(tx, {
        actorId,
        action: 'service_request.contact_viewed',
        targetType: 'service_request',
        targetId: id,
      });
    }
    return detailView(row);
  });
}

// ---- admin: status changes -----------------------------------------------------------------------

// PENDING -> IN_REVIEW. Repeating it on an IN_REVIEW request changes nothing; a closed request is a 409.
export function startReview(id, actorId) {
  return runInTransaction(async (tx) => {
    const moved = await repo.markInReview(id, actorId, tx);
    if (moved === 0) {
      const state = await repo.findState(id, tx);
      if (!state) throw new NotFoundError();
      if (state.status === 'IN_REVIEW') return { changed: false, status: state.status };
      throw closed();
    }
    await recordAudit(tx, {
      actorId,
      action: 'service_request.review_started',
      targetType: 'service_request',
      targetId: id,
    });
    return { changed: true, status: 'IN_REVIEW' };
  });
}

// PENDING or IN_REVIEW -> REJECTED, with an optional internal reason. Repeating it changes nothing.
export function rejectRequest(id, actorId, reason) {
  return runInTransaction(async (tx) => {
    const moved = await repo.reject(id, actorId, reason ?? null, [...DECIDABLE_STATUSES], tx);
    if (moved === 0) {
      const state = await repo.findState(id, tx);
      if (!state) throw new NotFoundError();
      if (state.status === 'REJECTED') return { changed: false, status: state.status };
      throw closed();
    }
    await recordAudit(tx, {
      actorId,
      action: 'service_request.rejected',
      targetType: 'service_request',
      targetId: id,
    });
    return { changed: true, status: 'REJECTED' };
  });
}

// The main workflow. ONE transaction:
//   1. lock the request row and read its status AS OF the lock (a second admin waits here, then sees SERVICE_CREATED);
//   2. create the service with catalog-admin's own rules and audit row (`service.create`);
//   3. link it: a conditional UPDATE that only moves an open request;
//   4. audit `service_request.service_created`.
// Any failure (taken slug, invalid form, closed request) rolls back all of it: no orphan service, no half-linked
// request. The database backs this up: UNIQUE(created_service_id) and the status CHECKs. The catalog cache is told
// only AFTER the commit, never for a rolled-back write.
export async function createServiceFromRequest(id, actorId, data) {
  let service;
  try {
    service = await runInTransaction(async (tx) => {
      const locked = await repo.lockRequest(id, tx);
      if (!locked) throw new NotFoundError();
      if (!DECIDABLE_STATUSES.includes(locked.status)) throw closed();

      const created = await createServiceInTransaction(tx, actorId, data, {
        requireActiveGroup: true,
      });
      const linked = await repo.linkCreatedService(
        id,
        created.id,
        actorId,
        [...DECIDABLE_STATUSES],
        tx,
      );
      // Cannot happen while we hold the lock; if it ever does, roll everything back rather than leave an orphan.
      if (linked !== 1) throw closed();

      await recordAudit(tx, {
        actorId,
        action: 'service_request.service_created',
        targetType: 'service_request',
        targetId: id,
      });
      return created;
    });
  } catch (err) {
    throw slugConflict(err);
  }
  catalogWriteCommitted();
  return {
    request: { id, status: 'SERVICE_CREATED' },
    service: { id: service.id, slug: service.slug, nameAr: service.nameAr },
  };
}

// The admin confirms that they SENT the WhatsApp message (opening the link proves nothing). Idempotent: the first
// confirmation wins; a repeat answers 200 with the first one and `alreadyNotified: true`, and writes nothing.
export function markNotified(id, actorId) {
  return runInTransaction(async (tx) => {
    const moved = await repo.markNotified(id, actorId, tx);
    if (moved === 1) {
      await recordAudit(tx, {
        actorId,
        action: 'service_request.customer_notified',
        targetType: 'service_request',
        targetId: id,
      });
    }
    // READ COMMITTED: this read sees a concurrent winner's commit.
    const state = await repo.findState(id, tx);
    if (!state) throw new NotFoundError();
    if (state.status !== 'SERVICE_CREATED') {
      throw new ConflictError('No service was created for this request', 'SERVICE_NOT_CREATED');
    }
    if (!state.notifiedAt) {
      // Converted, not notified, and still not updated: only an anonymized request gets here.
      throw new ConflictError('The customer data was removed', 'CUSTOMER_DATA_REMOVED');
    }
    return {
      alreadyNotified: moved === 0,
      notifiedAt: iso(state.notifiedAt),
      notifiedBy: state.notifiedBy?.fullName ?? null,
    };
  });
}
