import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { AppError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { buildWhatsAppLink, completedMessage } from '../../shared/whatsapp.js';
import { setLockTimeout } from './assignment.repository.js';
import { NOTIFY_LATE_MINUTES, OUTSTANDING_LIMIT, REPORT_MAX_DAYS } from './notification.policy.js';
import * as repo from './notification.repository.js';
import * as tickets from './tickets.repository.js';

// T5.2 (ADR-012, ADR-039): "the customer was notified on WhatsApp". Used by the employee route (only the employee who
// holds the completed ticket) and the admin route (any completed ticket). The actor is always the logged-in staff
// member, never something from the request.

const iso = (date) => (date ? new Date(date).toISOString() : null);

function notCompleted(status) {
  return new AppError('Only a completed ticket can be marked as notified', {
    status: 409,
    code: 'TICKET_NOT_COMPLETED',
    expose: true,
    details: { status },
  });
}

function view(row, moved) {
  return {
    publicCode: row.publicCode,
    notifiedAt: iso(row.notifiedAt),
    notifiedBy: { id: row.notifiedById, name: row.notifiedByName },
    alreadyNotified: !moved,
  };
}

// Marks the ticket notified, or returns the FIRST notification when it already was (idempotent: a double click or two
// concurrent requests give one event and the same answer). One transaction:
//   1. the conditional UPDATE in tickets.repository.js (status COMPLETED, not yet notified, owner when given). Two
//      concurrent calls queue on the row lock; the second re-checks `notified_at IS NULL` after the first commits and
//      moves nothing;
//   2. a read of the current row (in READ COMMITTED a new statement sees the winner's commit) that says why when
//      nothing moved.
// `ownerId` null means an admin; the admin path also writes an audit row.
export async function markNotified({ ticketId, actor, ownerId = null }) {
  return runInTransaction(async (tx) => {
    await setLockTimeout(tx); // a stuck row lock must not hold a connection of the pool

    const moved = await tickets.markNotified(tx, ticketId, actor, { ownerId });
    const row = await repo.readNotification(ticketId, tx);
    // Not mine (or reassigned away before completion) is the same answer as unknown: codes cannot be probed.
    if (!row || (ownerId !== null && row.employeeId !== ownerId)) throw new NotFoundError();
    if (row.status !== 'COMPLETED') throw notCompleted(row.status);

    if (moved && actor.type === 'ADMIN') {
      await recordAudit(tx, {
        actorId: actor.id,
        action: 'ticket.notified_marked',
        targetType: 'ticket',
        targetId: ticketId,
      });
    }
    return view(row, moved);
  });
}

// An admin opens the customer's contact of a completed ticket to send the WhatsApp message themselves (product
// decision 2). Same rule as for employees (ADR-036): the phone only for COMPLETED, and every view writes
// `ticket.contact_viewed` in the same transaction.
export async function contactForAdmin(adminId, ticketId) {
  return runInTransaction(async (tx) => {
    const row = await repo.readContactForAdmin(ticketId, tx);
    if (!row) throw new NotFoundError();
    if (row.status !== 'COMPLETED') throw notCompleted(row.status);

    await recordAudit(tx, {
      actorId: adminId,
      action: 'ticket.contact_viewed',
      targetType: 'ticket',
      targetId: ticketId,
    });

    return {
      ticketId: row.id,
      publicCode: row.publicCode,
      serviceName: row.serviceName,
      branchName: row.branchName,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      whatsappUrl: buildWhatsAppLink({
        phone: row.customerPhone,
        message: completedMessage(row),
      }),
      completedAt: iso(row.completedAt),
      notifiedAt: iso(row.notifiedAt),
      notifiedBy: row.notifiedById ? { id: row.notifiedById, name: row.notifiedByName } : null,
    };
  });
}

const round1 = (value) =>
  value === null || value === undefined ? null : Math.round(value * 10) / 10;

const rangeError = (path, message) =>
  new ValidationError([{ location: 'query', path, code: 'custom', message }]);

// { days } -> the last N days (unchanged since T5.3). { from, to } -> Riyadh calendar days, `to` inclusive (ADR-062),
// refused when `to` is after today or the range is longer than REPORT_MAX_DAYS, both against the database clock.
async function resolveWindow(query) {
  if (!query.from) return { window: { days: query.days }, days: query.days, range: null };
  const custom = await repo.customWindow(query.from, query.to);
  if (query.to > custom.today) throw rangeError('to', 'in_future');
  if (custom.days > REPORT_MAX_DAYS) throw rangeError('from', 'range_too_long');
  return {
    window: { start: custom.start, end: custom.end },
    days: custom.days,
    range: { from: query.from, to: query.to },
  };
}

// GET /admin/reports/notifications (T5.3): how long customers wait to be told, and who is still waiting. The window
// filters the delay statistics only; the outstanding list is every completed, un-notified ticket, whatever its age.
// `range` (ADR-062) is the custom range echoed back, or null for ?days=.
export async function notificationReport(query) {
  const { window, days, range } = await resolveWindow(query);
  const [stats, outstanding] = await Promise.all([
    repo.notificationDelayStats(window),
    repo.outstandingNotifications({ limit: OUTSTANDING_LIMIT, lateMinutes: NOTIFY_LATE_MINUTES }),
  ]);
  return {
    windowDays: days,
    range,
    lateAfterMinutes: NOTIFY_LATE_MINUTES,
    notifiedCount: stats.notifiedCount,
    avgMinutes: round1(stats.avgMinutes),
    p90Minutes: round1(stats.p90Minutes),
    maxMinutes: round1(stats.maxMinutes),
    outstanding: {
      count: outstanding.count,
      late: outstanding.late,
      oldest: outstanding.rows.map((row) => ({
        ticketId: row.ticketId,
        publicCode: row.publicCode,
        serviceName: row.serviceName,
        branchId: row.branchId,
        branchName: row.branchName,
        employeeId: row.employeeId,
        employeeName: row.employeeName,
        completedAt: iso(row.completedAt),
        waitingMinutes: row.waitingMinutes,
        late: row.waitingMinutes >= NOTIFY_LATE_MINUTES,
      })),
    },
  };
}
