import { createHash } from 'node:crypto';
import { runInTransaction } from '../../database/prisma.js';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { totalHalalas } from '../../shared/money.js';
import { normalizeSaudiMobile } from '../../shared/phone.js';
import * as repo from './booking.repository.js';
import {
  EXPIRY_BATCH_SIZE,
  EXPIRY_MAX_BATCHES_PER_RUN,
  MAX_UNPAID_PER_PHONE,
  UNPAID_TTL_MINUTES,
  PAYMENT_GRACE_MINUTES,
} from './booking.policy.js';
import {
  buildDetailsSchema,
  buildTicketDetails,
  tryParseStoredBookingForm,
} from './booking.schemas.js';
import { generateTicketCode } from './ticket-code.js';

const MAX_CODE_ATTEMPTS = 5;

function validationIssue(path, message) {
  return {
    location: 'body',
    path,
    code: 'custom',
    message,
  };
}

// One safe answer for: unknown service, inactive service/group/category, inactive or unknown branch, and a service
// whose stored form or price cannot be used. No hint which one it was.
const notBookable = () => new NotFoundError();

function parseCustomerPhone(phone) {
  const normalized = normalizeSaudiMobile(phone);

  if (!normalized) {
    throw new ValidationError([validationIssue('phone', 'invalid_saudi_mobile')]);
  }

  return normalized;
}

// The stored form must pass the same checks as when the admin saved it. A legacy row that does not is not bookable.
function parseForm(service) {
  const form = tryParseStoredBookingForm(service.formSchema, service.pricingModel);

  if (!form) {
    logger.warn({ serviceSlug: service.slug }, 'booking refused: stored form is invalid');
  }

  return form;
}

function parseSubmittedDetails(form, rawDetails) {
  const parsed = buildDetailsSchema(form).safeParse(rawDetails);

  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((issue) => ({
        location: 'body',
        path: ['details', ...issue.path].join('.'),
        code: issue.code,
        message: issue.message,
      })),
    );
  }

  const details = buildTicketDetails(form, parsed.data);

  if (!details) {
    throw new ValidationError([validationIssue('details', 'details_too_large')]);
  }

  return { values: details.values, details };
}

function calculatePricing(service, values) {
  if (!Number.isSafeInteger(service.priceHalalas) || service.priceHalalas <= 0) {
    logger.warn({ serviceSlug: service.slug }, 'booking refused: service has no usable price');
    throw notBookable();
  }

  const quantity = service.pricingModel === 'PER_UNIT' ? values.quantity : 1;
  const total = totalHalalas(service.priceHalalas, quantity);

  if (total === null) {
    throw new ValidationError([validationIssue('details.quantity', 'total_exceeds_limit')]);
  }

  return { quantity, totalHalalas: total };
}

export async function getBookingOptions(slug) {
  const service = await repo.findBookableServiceBySlug(slug);

  if (!service) throw notBookable();

  const form = parseForm(service);

  if (!form) throw notBookable();

  const branches = await repo.listActiveBranches();
  const { serviceGroup, ...publicService } = service;

  return {
    service: {
      ...publicService,
      formSchema: form,
      groupNameAr: serviceGroup.nameAr,
      category: serviceGroup.category,
    },
    branches,
  };
}

// Same normalized request -> same fingerprint. Answers are listed in sorted key order, so key order never matters.
// It is a hash: the phone and the answers are not readable from it.
export function fingerprintOf(input, customerPhone) {
  const details = Object.keys(input.details)
    .sort()
    .map((key) => [key, input.details[key]]);

  const body = [
    input.serviceSlug,
    input.branchId,
    input.fullName,
    customerPhone,
    input.email,
    details,
  ];

  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
}

// The customer-facing view of a ticket. No database id, no fingerprint, no customer data.
function view(row) {
  return {
    publicCode: row.publicCode,
    status: row.status,
    serviceName: row.serviceName,
    branchName: row.branchName,
    pricingModel: row.pricingModel,
    priceUnitLabel: row.priceUnitLabel,
    unitPriceHalalas: row.unitPriceHalalas,
    quantity: row.quantity,
    totalHalalas: row.totalHalalas,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

function replay(existing, fingerprint) {
  if (existing.fingerprint !== fingerprint) {
    throw new ConflictError(
      'Idempotency key was used for a different request',
      'IDEMPOTENCY_CONFLICT',
    );
  }

  return { ticket: view(existing), created: false };
}

// Returns { ticket, created }. `input` is the validated body; `idempotencyKey` comes from the header.
export async function createBooking(input, idempotencyKey) {
  // Cheap checks first, before any database work.
  const customerPhone = parseCustomerPhone(input.phone);
  const fingerprint = fingerprintOf(input, customerPhone);

  // A retry of a request that already worked returns the same ticket, even if the service was edited or turned off
  // since.
  const earlier = await repo.findByIdempotencyKey(idempotencyKey);
  if (earlier) return replay(earlier, fingerprint);

  // Read and validate WITHOUT a transaction or a lock: an invalid request must cost almost nothing.
  const service = await repo.findBookableServiceBySlug(input.serviceSlug);
  if (!service) throw notBookable();

  const form = parseForm(service);
  if (!form) throw notBookable();

  const parsed = parseSubmittedDetails(form, input.details);
  const pricing = calculatePricing(service, parsed.values);

  // Anti-abuse (T2.6): one phone number cannot hold more than a few unpaid tickets at once. It runs after the replay
  // check (a retry of a finished booking is never blocked) and before any lock. It is a soft limit: two requests
  // arriving at the same instant can both pass, so the count can briefly exceed the maximum by the number of parallel
  // requests. The per-IP limiter bounds that.
  const unpaid = await repo.countRecentUnpaidByPhone(customerPhone, UNPAID_TTL_MINUTES);

  if (unpaid >= MAX_UNPAID_PER_PHONE) {
    throw new AppError('Too many unpaid tickets for this phone number', {
      status: 429,
      code: 'TOO_MANY_UNPAID_TICKETS',
      expose: true,
    });
  }

  const result = await runInTransaction(async (tx) => {
    // The only lock: the branch row, FOR SHARE (ADR-023). Everything else is a plain read or the insert.
    const branch = await repo.lockActiveBranch(input.branchId, tx);

    if (!branch) throw notBookable();

    for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt += 1) {
      const publicCode = generateTicketCode();

      const row = await repo.insertTicket(
        {
          publicCode,
          serviceId: service.id,
          serviceName: service.nameAr, // snapshot
          pricingModel: service.pricingModel, // snapshot
          unitPriceHalalas: service.priceHalalas, // snapshot
          priceUnitLabel: service.priceUnitLabel, // snapshot
          quantity: pricing.quantity,
          totalHalalas: pricing.totalHalalas,
          branchId: branch.id,
          customerName: input.fullName,
          customerPhone,
          customerEmail: input.email,
          details: parsed.details,
          idempotencyKey,
          fingerprint,
        },
        tx,
      );

      if (row) {
        await repo.createTicketEvent(
          {
            ticketId: row.id,
            type: 'ticket_created',
            actorType: 'CUSTOMER',
            data: {
              serviceSlug: service.slug,
              pricingModel: service.pricingModel,
              quantity: pricing.quantity,
            },
          },
          tx,
        );

        return {
          created: true,
          ticket: view({
            publicCode,
            status: 'UNPAID',
            serviceName: service.nameAr,
            branchName: branch.nameAr,
            pricingModel: service.pricingModel,
            priceUnitLabel: service.priceUnitLabel,
            unitPriceHalalas: service.priceHalalas,
            quantity: pricing.quantity,
            totalHalalas: pricing.totalHalalas,
            createdAt: row.createdAt,
          }),
        };
      }

      // Nothing was inserted: either the same form won a race (its ticket exists now) or the random code was
      // already used (then try a new code).
      const existing = await repo.findByIdempotencyKey(idempotencyKey, tx);
      if (existing) return { created: false, existing };
    }

    throw new AppError('Could not generate a unique ticket code', {
      status: 503,
      code: 'TICKET_CODE_UNAVAILABLE',
    });
  });

  return result.created ? result : replay(result.existing, fingerprint);
}

// The expiry job's work: cancel UNPAID tickets older than UNPAID_TTL_MINUTES. Returns how many were cancelled.
// After an outage there can be a backlog: keep going in batches, but stop after a fixed number so one run is bounded.
export async function expireUnpaidTickets() {
  let total = 0;

  for (let batch = 0; batch < EXPIRY_MAX_BATCHES_PER_RUN; batch += 1) {
    const cancelled = await repo.cancelExpiredUnpaid({
      windowMinutes: UNPAID_TTL_MINUTES,
      batchSize: EXPIRY_BATCH_SIZE,
      graceMinutes: PAYMENT_GRACE_MINUTES,
    });

    total += cancelled;
    if (cancelled < EXPIRY_BATCH_SIZE) break;
  }

  if (total > 0) logger.info({ cancelled: total }, 'unpaid tickets expired');

  return total;
}
