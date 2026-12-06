import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { completeTicket } from '../../src/modules/staff-tickets/staff-tickets.service.js';
import { idle } from '../../src/modules/tickets/assignment.trigger.js';
import { sweepExpiredTickets, timeOutTicket } from '../../src/modules/tickets/timeout.service.js';
import {
  createCatalog,
  createPayment,
  createStaff,
  createTicket,
  eventTypes,
  HOUR,
  ticketRow,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';

// T4.11 (ADR-007, ADR-033, ADR-036): the employee completes a ticket at the very instant its deadline passes and the
// sweeper times it out. Exactly ONE of them may win, whatever the interleaving. Real Postgres, nothing mocked.
//
// Why "exactly one" is not a one-liner: Complete needs `due_at > now()` and the sweeper needs `due_at <= now()`, and
// each evaluates `now()` at the start of ITS OWN transaction. There are three legal interleavings:
//   1. complete wins      -> COMPLETED, the sweeper does nothing;
//   2. the sweeper wins   -> REFUND_PENDING (timed out, refund and email queued), complete is refused;
//   3. neither acts yet   -> the sweeper listed the ticket before the deadline and complete started after it: the
//                            ticket is still IN_PROGRESS and the NEXT sweep times it out.
// The assertions below hold for all three, and a second sweep after the deadline settles case 3.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const ITERATIONS = 50;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let ctx;
let owner;

async function inProgress(due, over = {}) {
  const ticket = await createTicket(ctx, {
    status: 'IN_PROGRESS',
    employeeId: owner.id,
    paidAt: new Date(due.getTime() - 24 * HOUR),
    dueAt: due,
    ...over,
  });
  await createPayment(ticket.id);
  return ticket;
}

const refundsOf = (ticketId) => prisma.refund.count({ where: { payment: { ticketId } } });
const emailsOf = (ticketId) => prisma.emailOutbox.count({ where: { ticketId } });

// The invariants of "one outcome". `completion` is the settled result of completeTicket.
async function assertOneOutcome(ticket, completion, label) {
  const row = await ticketRow(ticket.id);
  const events = await eventTypes(ticket.id);

  if (row.status === 'COMPLETED') {
    expect(completion.status, label).toBe('fulfilled');
    expect(events, label).toEqual(['completed']); // no timed_out, no refund_requested
    expect(row.completedAt, label).not.toBeNull();
    // The database compares at microsecond precision, the columns keep milliseconds: a completion at 544.7 ms is
    // stored as 545 ms and may equal a deadline of 545 ms. "Not after the deadline" is therefore <=, not <.
    expect(row.completedAt.getTime(), `${label}: completed after the deadline`).toBeLessThanOrEqual(
      row.dueAt.getTime(),
    );
    expect(row.timedOutAt, label).toBeNull();
    expect(await refundsOf(ticket.id), label).toBe(0);
    expect(await emailsOf(ticket.id), label).toBe(0);
    return 'completed';
  }

  expect(row.status, label).toBe('REFUND_PENDING');
  expect(completion.status, label).toBe('rejected'); // the employee was told no
  expect(['TICKET_DEADLINE_PASSED', 'TICKET_STATE_CHANGED'], label).toContain(
    completion.reason.code,
  );
  expect(events, label).toEqual(['timed_out', 'refund_requested']); // no completed
  expect(row.completedAt, label).toBeNull();
  expect(row.timedOutAt, label).not.toBeNull();
  expect(await refundsOf(ticket.id), label).toBe(1); // one refund row, one email, whatever the sweepers did
  expect(await emailsOf(ticket.id), label).toBe(1);
  return 'timedOut';
}

integrationDescribe('complete versus timeout (T4.11) on a real database', () => {
  beforeEach(async () => {
    await idle();
    await resetDb();
    ctx = await createCatalog();
    owner = await createStaff(ctx);
  });

  it(`${ITERATIONS} races at the deadline, complete against TWO sweepers: always exactly one outcome`, async () => {
    const tally = { completed: 0, timedOut: 0, neitherThenTimedOut: 0 };

    for (let i = 0; i < ITERATIONS; i += 1) {
      const due = new Date(Date.now() + 150);
      const ticket = await inProgress(due);
      const label = `iteration ${i}`;

      // Fire a few milliseconds BEFORE the deadline, with random jitter, so every interleaving gets its turn.
      await sleep(Math.max(0, due.getTime() - Date.now() - Math.floor(Math.random() * 30)));
      const [completion] = await Promise.allSettled([
        completeTicket(owner.id, ticket.publicCode),
        sweepExpiredTickets(),
        sweepExpiredTickets(), // a second app instance
      ]);

      // Case 3 ("neither acted yet") is only legal while the ticket is still open and the employee was refused.
      const afterRace = await ticketRow(ticket.id);
      const stillOpen = afterRace.status === 'IN_PROGRESS';
      if (stillOpen) {
        expect(completion.status, label).toBe('rejected');
        await sleep(Math.max(0, due.getTime() - Date.now() + 20)); // now it is really past the deadline
        await sweepExpiredTickets();
      }

      const outcome = await assertOneOutcome(ticket, completion, label);
      tally[stillOpen ? 'neitherThenTimedOut' : outcome] += 1;
    }

    expect(tally.completed + tally.timedOut + tally.neitherThenTimedOut).toBe(ITERATIONS);
  }, 120_000);

  it('after the deadline Complete ALWAYS fails, never once succeeds (20 times, with a sweeper running)', async () => {
    for (let i = 0; i < 20; i += 1) {
      const ticket = await inProgress(new Date(Date.now() - HOUR));
      const [completion] = await Promise.allSettled([
        completeTicket(owner.id, ticket.publicCode),
        sweepExpiredTickets(),
      ]);

      expect(completion.status, `iteration ${i}`).toBe('rejected');
      expect(completion.reason.code).toBe('TICKET_DEADLINE_PASSED');
      await sweepExpiredTickets();
      expect(await assertOneOutcome(ticket, completion, `iteration ${i}`)).toBe('timedOut');
    }
  }, 60_000);

  it('a ticket completed in time is never timed out later, not even by a sweeper that listed it before', async () => {
    const due = new Date(Date.now() + 400);
    const ticket = await inProgress(due);

    // The sweeper's list would have been taken now (the ticket is open) ...
    await completeTicket(owner.id, ticket.publicCode); // ... and the employee completes before the lock is taken
    await sleep(due.getTime() - Date.now() + 30); // the deadline passes

    expect(await timeOutTicket(ticket.id)).toEqual({ timedOut: false }); // what the stale sweeper would call
    expect(await sweepExpiredTickets()).toBe(0);

    expect(await assertOneOutcome(ticket, { status: 'fulfilled' }, 'late sweeper')).toBe(
      'completed',
    );
  });

  it('a ticket that was timed out is not timed out twice (one refund row, one email)', async () => {
    const ticket = await inProgress(new Date(Date.now() - HOUR));

    const results = await Promise.all([
      timeOutTicket(ticket.id),
      timeOutTicket(ticket.id),
      timeOutTicket(ticket.id),
    ]);
    await sweepExpiredTickets();

    expect(results.filter((r) => r.timedOut)).toHaveLength(1);
    expect(await eventTypes(ticket.id)).toEqual(['timed_out', 'refund_requested']);
    expect(await refundsOf(ticket.id)).toBe(1);
    expect(await emailsOf(ticket.id)).toBe(1);
  });
});
