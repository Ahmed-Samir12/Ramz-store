import { prisma } from '../../database/prisma.js';

// ONE query: the code AND the phone must both match. Whether the code or the phone was wrong is never visible to
// the caller (or to the code that calls this), so nothing can leak it. Only what the customer may see is selected:
// no name, phone, email, price, form answers or employee.
export function findTicketByCodeAndPhone(publicCode, customerPhone, db = prisma) {
  return db.ticket.findFirst({
    where: { publicCode, customerPhone },
    select: {
      publicCode: true,
      status: true,
      serviceNameSnapshot: true,
      createdAt: true,
      paidAt: true,
      dueAt: true,
      completedAt: true,
      timedOutAt: true,
      branch: { select: { nameAr: true } },
    },
  });
}
