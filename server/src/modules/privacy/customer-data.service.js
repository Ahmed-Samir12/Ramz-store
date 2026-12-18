// A customer's request for a copy of their data, or for its erasure (T8.4, ADR-055). Run by an admin on the server
// (scripts/customer-data.js), never through the web: a request arrives by phone or email and staff act on it.
//
// Identity (owner's decision): the ticket code AND the phone number used for that booking must match. The request
// then covers every ticket and monthly agreement with the same phone AND the same email as that ticket: a code is
// proof for one booking, the phone plus email is the customer.
//
// Erase (owner's decision): the same removal as the 24-month retention, done early. Removed: name, phone, email,
// form answers, the idempotency key and fingerprint, the emails' address and content. Kept: the ticket number,
// service, price, dates, status, payments, refunds and events (accounting and disputes; the period is for the lawyer
// and accountant). Refused while any of the customer's tickets is open or has money moving, or an agreement runs.
// Every export and erase writes an audit row (who, what, which ticket code). Nothing is ever logged with customer data.
//
// Service requests (ADR-066) hold a name, a phone and a description but no email. They are covered by PHONE: a request
// by ticket code + phone also covers every service request with that phone, and a customer who never booked can be
// verified with a request reference (SR-XXXXXXXX) + the phone used for it, which covers their service requests only.
// Service requests never block an erase (no money moves through them). OWNER DECISION PENDING (ADR-066): phone alone
// identifies the requester, so two people sharing one phone are one requester.
import { prisma, runInTransaction } from '../../database/prisma.js';
import { AppError } from '../../shared/errors.js';
import { recordAudit } from '../../shared/audit.js';
import { normalizeSaudiMobile } from '../../shared/phone.js';
import { anonymizeOnRequest } from '../tickets/tickets.repository.js';
import * as serviceRequests from '../service-requests/service-requests.repository.js';
import { REFERENCE_PATTERN } from '../service-requests/service-requests.reference.js';

export const CLOSED = Object.freeze(['COMPLETED', 'REFUNDED', 'CANCELLED']);
const AGREEMENT_ENDED = Object.freeze(['EXPIRED', 'CANCELLED']);
const CODE = /^RZ-?([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8})$/;

export function normalizeCode(input) {
  const match = CODE.exec(
    String(input ?? '')
      .trim()
      .toUpperCase(),
  );
  return match ? `RZ-${match[1]}` : null;
}

// SR-XXXXXXXX (ADR-066), case and an optional hyphen forgiven like ticket codes.
export function normalizeRequestRef(input) {
  const text = String(input ?? '')
    .trim()
    .toUpperCase()
    .replace(/^SR-?/, 'SR-');
  return REFERENCE_PATTERN.test(text) ? text : null;
}

async function requireAdmin(db, staffEmail) {
  const staff = await db.employee.findFirst({
    where: {
      email: String(staffEmail ?? '')
        .trim()
        .toLowerCase(),
      role: 'ADMIN',
      active: true,
    },
    select: { id: true },
  });
  if (!staff) throw new AppError('Not an active admin', { status: 403, code: 'NOT_AN_ADMIN' });
  return staff.id;
}

// The verified customer: the ticket (or service request) whose code AND phone match. One answer for every mismatch
// (like tracking). A service request proves only the phone: such a customer has no email, so no ticket is covered.
async function verifiedCustomer(db, code, phone) {
  const customerPhone = normalizeSaudiMobile(phone);
  const requestRef = normalizeRequestRef(code);
  if (requestRef) {
    const request = customerPhone
      ? await serviceRequests.findByRefAndPhone(requestRef, customerPhone, db)
      : null;
    if (!request) {
      throw new AppError('Code and phone do not match a booking', {
        status: 404,
        code: 'NO_MATCH',
      });
    }
    return { publicCode: requestRef, phone: request.customerPhone, email: null };
  }
  const publicCode = normalizeCode(code);
  const ticket =
    publicCode && customerPhone
      ? await db.ticket.findFirst({
          where: { publicCode, customerPhone, anonymizedAt: null },
          select: { customerPhone: true, customerEmail: true },
        })
      : null;
  if (!ticket) {
    throw new AppError('Code and phone do not match a booking', { status: 404, code: 'NO_MATCH' });
  }
  return { publicCode, phone: ticket.customerPhone, email: ticket.customerEmail };
}

const ticketSelect = {
  id: true,
  publicCode: true,
  serviceNameSnapshot: true,
  status: true,
  priceHalalas: true,
  customerName: true,
  customerPhone: true,
  customerEmail: true,
  details: true,
  createdAt: true,
  paidAt: true,
  completedAt: true,
  branch: { select: { nameAr: true } },
  review: {
    select: { displayName: true, rating: true, body: true, status: true, createdAt: true },
  },
  payments: {
    select: {
      amountHalalas: true,
      status: true,
      createdAt: true,
      paidAt: true,
      refund: { select: { amountHalalas: true, status: true, createdAt: true } },
    },
  },
  emailOutbox: { select: { kind: true, status: true, sentAt: true } },
};

const agreementSelect = {
  id: true,
  publicCode: true,
  status: true,
  customerName: true,
  customerPhone: true,
  customerEmail: true,
  currentPeriodStartAt: true,
  currentPeriodEndAt: true,
  createdAt: true,
};

// The form answers with their labels, as the customer saw them: [{ label, value }].
function answers(details) {
  const fields = Array.isArray(details?.fields) ? details.fields : [];
  const values = details?.values && typeof details.values === 'object' ? details.values : {};
  // Field snapshot shape: booking.schemas.js snapshotFields ({ name, label, type, required }).
  return fields
    .filter((f) => f && Object.hasOwn(values, f.name))
    .map((f) => ({ label: f.label ?? f.name, value: values[f.name] }));
}

async function customerRecords(db, customer) {
  const requests = await serviceRequests.findByPhone(customer.phone, db);
  // Verified by a service request: phone only, no email, so no ticket or agreement is this customer's for sure.
  if (customer.email === null) return { tickets: [], agreements: [], requests };
  const where = {
    customerPhone: customer.phone,
    customerEmail: customer.email,
    anonymizedAt: null,
  };
  const [tickets, agreements] = await Promise.all([
    db.ticket.findMany({ where, select: ticketSelect, orderBy: { createdAt: 'asc' } }),
    db.monthlyAgreement.findMany({ where, select: agreementSelect, orderBy: { createdAt: 'asc' } }),
  ]);
  return { tickets, agreements, requests };
}

export async function exportCustomerData({ code, phone, staffEmail }, db = prisma) {
  const actorId = await requireAdmin(db, staffEmail);
  const customer = await verifiedCustomer(db, code, phone);
  const { tickets, agreements, requests } = await customerRecords(db, customer);
  await recordAudit(db, {
    actorId,
    action: 'customer.data_exported',
    targetType: 'ticket',
    targetId: customer.publicCode,
  });
  return {
    generatedAt: new Date().toISOString(),
    customer: { phone: customer.phone, email: customer.email },
    tickets: tickets.map((t) => ({
      code: t.publicCode,
      service: t.serviceNameSnapshot,
      branch: t.branch?.nameAr ?? null,
      status: t.status,
      priceSar: t.priceHalalas / 100,
      name: t.customerName,
      phone: t.customerPhone,
      email: t.customerEmail,
      answers: answers(t.details),
      createdAt: t.createdAt,
      paidAt: t.paidAt,
      completedAt: t.completedAt,
      payments: t.payments.map((p) => ({
        amountSar: p.amountHalalas / 100,
        status: p.status,
        createdAt: p.createdAt,
        paidAt: p.paidAt,
        refund: p.refund
          ? {
              amountSar: p.refund.amountHalalas === null ? null : p.refund.amountHalalas / 100,
              status: p.refund.status,
              createdAt: p.refund.createdAt,
            }
          : null,
      })),
      emails: t.emailOutbox.map((e) => ({ kind: e.kind, status: e.status, sentAt: e.sentAt })),
      review: t.review
        ? {
            name: t.review.displayName,
            rating: t.review.rating,
            text: t.review.body,
            status: t.review.status,
            createdAt: t.review.createdAt,
          }
        : null,
    })),
    monthlyAgreements: agreements.map((a) => ({
      code: a.publicCode,
      status: a.status,
      name: a.customerName,
      phone: a.customerPhone,
      email: a.customerEmail,
      periodStart: a.currentPeriodStartAt,
      periodEnd: a.currentPeriodEndAt,
      createdAt: a.createdAt,
    })),
    serviceRequests: requests.map((r) => ({
      reference: r.publicRef,
      status: r.status,
      group: r.serviceGroup.nameAr,
      name: r.customerName,
      phone: r.customerPhone,
      requestedService: r.requestedName,
      description: r.description,
      createdAt: r.createdAt,
    })),
  };
}

// Without confirm: only says what would happen (nothing changes, no audit row).
export async function eraseCustomerData({ code, phone, staffEmail, confirm = false }) {
  return runInTransaction(async (tx) => {
    const actorId = await requireAdmin(tx, staffEmail);
    const customer = await verifiedCustomer(tx, code, phone);
    const { tickets, agreements } = await customerRecords(tx, customer);

    // Lock the rows, then decide on what is locked (a payment could land in between otherwise).
    const ticketIds = tickets.map((t) => t.id);
    const agreementIds = agreements.map((a) => a.id);
    if (ticketIds.length)
      await tx.$queryRaw`SELECT id FROM tickets WHERE id = ANY(${ticketIds}) FOR UPDATE`;
    if (agreementIds.length) {
      await tx.$queryRaw`SELECT id FROM monthly_package_agreements WHERE id = ANY(${agreementIds}::uuid[]) FOR UPDATE`;
    }
    const locked = await customerRecords(tx, customer);
    const blocking = [
      ...locked.tickets
        .filter((t) => !CLOSED.includes(t.status))
        .map((t) => `${t.publicCode} ${t.status}`),
      ...locked.agreements
        .filter((a) => !AGREEMENT_ENDED.includes(a.status))
        .map((a) => `${a.publicCode} ${a.status}`),
    ];
    const plan = {
      tickets: locked.tickets.map((t) => t.publicCode),
      monthlyAgreements: locked.agreements.map((a) => a.publicCode),
      serviceRequests: locked.requests.map((r) => r.publicRef),
      blocking,
    };
    if (blocking.length) {
      throw new AppError('Open tickets or agreements: finish or cancel them first', {
        status: 409,
        code: 'CUSTOMER_HAS_OPEN_RECORDS',
        details: plan,
      });
    }
    if (!confirm) return { ...plan, erased: false };

    const ids = locked.tickets.map((t) => t.id);
    if (ids.length) {
      await anonymizeOnRequest(tx, { ids, actorId });
      // The review (ADR-058): its name and words are the customer's own data, so it is deleted, published or not.
      await tx.review.deleteMany({ where: { ticketId: { in: ids } } });
      // The emails' address and content (name, ticket code). An email not sent yet will never be: it has no address.
      await tx.$executeRaw`
        UPDATE email_outbox
        SET to_email = '', template_data = '{}'::jsonb,
            status = CASE WHEN status = 'PENDING' THEN 'FAILED'::"EmailStatus" ELSE status END,
            last_error_code = CASE WHEN status = 'PENDING' THEN 'customer_data_removed' ELSE last_error_code END
        WHERE ticket_id = ANY(${ids})`;
    }
    const agreementIdsLocked = locked.agreements.map((a) => a.id);
    if (agreementIdsLocked.length) {
      await tx.$executeRaw`
        UPDATE monthly_package_agreements
        SET customer_name = '', customer_phone = '', customer_email = '', anonymized_at = now()
        WHERE id = ANY(${agreementIdsLocked}::uuid[])`;
    }
    // ADR-066: the customer's service requests (name, phone, description). The requests and the services published
    // from them stay; only the personal data goes.
    const requestIds = locked.requests.map((r) => r.id);
    if (requestIds.length) await serviceRequests.anonymizeByIds(requestIds, tx);
    await recordAudit(tx, {
      actorId,
      action: 'customer.data_erased',
      targetType: 'ticket',
      targetId: customer.publicCode,
    });
    return { ...plan, erased: true };
  });
}
