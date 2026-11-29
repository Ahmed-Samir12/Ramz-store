import { runInTransaction } from '../../database/prisma.js';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { totalHalalas } from '../../shared/money.js';
import { normalizeSaudiMobile } from '../../shared/phone.js';
import * as repo from './booking.repository.js';
import {
  buildDetailsSchema,
  buildTicketDetails,
  parseStoredBookingForm,
} from './booking.schemas.js';
import { generateTicketCode } from './ticket-code.js';

const MAX_UNPAID_PER_PHONE = 5;
const UNPAID_WINDOW_MS = 30 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;

function validationIssue(path, message) {
  return {
    location: 'body',
    path,
    code: 'custom',
    message,
  };
}

function isPublicCodeCollision(error) {
  if (error?.code !== 'P2002') return false;
  return error.meta?.driverAdapterError?.cause?.constraint?.index === 'tickets_public_code_key';
}

function parseCustomerPhone(phone) {
  const normalized = normalizeSaudiMobile(phone);

  if (!normalized) {
    throw new ValidationError([validationIssue('phone', 'invalid_saudi_mobile')]);
  }

  return normalized;
}

function parseSubmittedDetails(service, rawDetails) {
  const form = parseStoredBookingForm(service.formSchema, service.pricingModel);
  const schema = buildDetailsSchema(form);
  const parsed = schema.safeParse(rawDetails);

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

  return {
    form,
    values: details.values,
    details,
  };
}

function calculatePricing(service, values) {
  if (!Number.isInteger(service.priceHalalas) || service.priceHalalas <= 0) {
    throw new AppError('Invalid service price configuration');
  }

  const quantity = service.pricingModel === 'PER_UNIT' ? values.quantity : 1;

  const total = totalHalalas(service.priceHalalas, quantity);

  if (total === null) {
    throw new ValidationError([validationIssue('details.quantity', 'total_exceeds_limit')]);
  }

  return {
    quantity,
    totalHalalas: total,
  };
}

export async function getBookingOptions(slug) {
  const service = await repo.findBookableServiceBySlug(slug);

  if (!service) throw new NotFoundError();

  const form = parseStoredBookingForm(service.formSchema, service.pricingModel);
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

export async function createBooking(input) {
  const customerPhone = parseCustomerPhone(input.phone);

  for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt += 1) {
    const publicCode = generateTicketCode();

    try {
      return await runInTransaction(async (tx) => {
        // These locks prevent booking against a service or branch being deactivated.
        const lockedService = await repo.lockBookableService(input.serviceSlug, tx);

        if (lockedService.length === 0) {
          throw new NotFoundError();
        }

        const lockedBranch = await repo.lockActiveBranch(input.branchId, tx);

        if (lockedBranch.length === 0) {
          throw new ValidationError([validationIssue('branchId', 'invalid_branch')]);
        }

        // Serialize same-phone requests before enforcing the abuse limit.
        await repo.lockCustomerPhone(customerPhone, tx);

        const since = new Date(Date.now() - UNPAID_WINDOW_MS);
        const unpaidCount = await repo.countRecentUnpaidTicketsByPhone(customerPhone, since, tx);

        if (unpaidCount >= MAX_UNPAID_PER_PHONE) {
          throw new ConflictError(
            'Too many unpaid bookings for this phone number',
            'BOOKING_LIMIT_REACHED',
          );
        }

        const service = await repo.findBookableServiceBySlug(input.serviceSlug, tx);

        if (!service) throw new NotFoundError();

        const parsed = parseSubmittedDetails(service, input.details);
        const pricing = calculatePricing(service, parsed.values);

        const ticket = await repo.createTicket(
          {
            publicCode,
            serviceId: service.id,
            serviceNameSnapshot: service.nameAr,
            priceHalalas: pricing.totalHalalas,
            branchId: input.branchId,
            customerName: input.fullName,
            customerPhone,
            customerEmail: input.email,
            status: 'UNPAID',
            details: parsed.details,
            pricingModelSnapshot: service.pricingModel,
            unitPriceHalalas: service.priceHalalas,
            quantity: pricing.quantity,
            priceUnitLabelSnapshot: service.priceUnitLabel,
          },
          tx,
        );

        await repo.createTicketEvent(
          {
            ticketId: ticket.id,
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

        return { publicCode: ticket.publicCode };
      });
    } catch (error) {
      if (isPublicCodeCollision(error)) {
        if (attempt < MAX_CODE_ATTEMPTS) continue;
        throw new AppError('Could not generate a unique ticket code', {
          status: 503,
          code: 'TICKET_CODE_UNAVAILABLE',
        });
      }
      throw error;
    }
  }

  throw new AppError('Could not generate a unique ticket code', {
    status: 503,
    code: 'TICKET_CODE_UNAVAILABLE',
  });
}
