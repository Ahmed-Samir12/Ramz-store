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

// Coordinate with catalog-admin's FOR UPDATE service lock.
// A booking must not use a service while it is being deactivated or edited.
export function lockBookableService(slug, db) {
  return db.$queryRaw`
    SELECT s.id
    FROM services s
    INNER JOIN service_groups sg ON sg.id = s.service_group_id
    INNER JOIN categories c ON c.id = sg.category_id
    WHERE
      s.slug = ${slug}
      AND s.active = TRUE
      AND sg.active = TRUE
      AND c.active = TRUE
    FOR SHARE OF s, sg, c
  `;
}

// Coordinate with catalog-admin's branch deactivation lock (ADR-023).
export function lockActiveBranch(branchId, db) {
  return db.$queryRaw`
    SELECT id
    FROM branches
    WHERE id = ${branchId}
      AND active = TRUE
    FOR SHARE
  `;
}

// Serialize requests for the same phone so concurrent bookings cannot all
// pass the unpaid-ticket limit based on the same old count.
export function lockCustomerPhone(phone, db) {
  return db.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${phone}, 0))
  `;
}

export function countRecentUnpaidTicketsByPhone(phone, since, db) {
  return db.ticket.count({
    where: {
      customerPhone: phone,
      status: 'UNPAID',
      createdAt: { gte: since },
    },
  });
}

export function createTicket(data, db) {
  return db.ticket.create({
    data,
    select: {
      id: true,
      publicCode: true,
    },
  });
}

export function createTicketEvent(data, db) {
  return db.ticketEvent.create({ data });
}
