import { describe, expect, it } from 'vitest';
import { formatDateTime } from './format.js';
import { TICKET_STATUS, statusInfo, ticketDeadlines, ticketTimeline } from './ticketStatus.js';

// Every value of the server's TicketStatus enum (server/prisma/schema.prisma).
const SERVER_STATUSES = [
  'UNPAID',
  'PAID_UNASSIGNED',
  'ASSIGNED',
  'IN_PROGRESS',
  'COMPLETED',
  'TIMED_OUT',
  'REFUND_PENDING',
  'REFUNDED',
  'REFUND_FAILED',
  'CANCELLED',
];

describe('ticket status labels', () => {
  it('has an Arabic label and a tone for every server status, and nothing extra', () => {
    expect(Object.keys(TICKET_STATUS).sort()).toEqual([...SERVER_STATUSES].sort());

    for (const status of SERVER_STATUSES) {
      expect(statusInfo(status).label).toMatch(/[\u0600-\u06FF]/);
      expect(['ok', 'warn', 'info', 'muted']).toContain(statusInfo(status).tone);
    }
  });

  it('explains that a refund can take several days for timed-out and refunded tickets', () => {
    for (const status of ['TIMED_OUT', 'REFUND_PENDING', 'REFUNDED']) {
      expect(statusInfo(status).note).toContain('عدة أيام');
    }
  });

  it('still shows something for a status it does not know', () => {
    expect(statusInfo('SOMETHING_NEW').label).toBeTruthy();
  });
});

describe('ticketDeadlines', () => {
  const base = {
    createdAt: '2026-11-29T10:00:00.000Z',
    expiresAt: null,
    paidAt: null,
    dueAt: null,
  };

  it('lists only the deadlines that exist', () => {
    expect(ticketDeadlines({ ...base, status: 'COMPLETED' })).toEqual([]);
  });

  it('shows the work deadline only while the work is open', () => {
    const dueAt = '2026-11-30T10:05:00.000Z';
    expect(ticketDeadlines({ ...base, status: 'IN_PROGRESS', dueAt }).map((d) => d.label)).toEqual([
      'الموعد النهائي للتنفيذ',
    ]);
    expect(ticketDeadlines({ ...base, status: 'COMPLETED', dueAt })).toEqual([]);
  });

  it('shows when an unpaid ticket will be cancelled', () => {
    const deadlines = ticketDeadlines({
      ...base,
      status: 'UNPAID',
      expiresAt: '2026-11-29T10:30:00.000Z',
    });
    expect(deadlines.map((d) => d.label)).toEqual(['يُلغى تلقائياً إن لم يُدفع قبل']);
  });
});

describe('ticketTimeline', () => {
  const T = {
    createdAt: '2026-11-29T10:00:00.000Z',
    paidAt: '2026-11-29T10:05:00.000Z',
    completedAt: '2026-11-29T12:00:00.000Z',
    timedOutAt: '2026-11-30T10:06:00.000Z',
  };
  const states = (status, extra = {}) =>
    ticketTimeline({ status, ...T, ...extra }).map((s) => `${s.key}:${s.state}`);

  it('walks the normal path: the first unfinished step is the current one', () => {
    expect(states('UNPAID', { paidAt: null })).toEqual([
      'received:done',
      'payment:current',
      'assignment:upcoming',
      'work:upcoming',
      'done:upcoming',
    ]);
    expect(states('PAID_UNASSIGNED')).toEqual([
      'received:done',
      'payment:done',
      'assignment:current',
      'work:upcoming',
      'done:upcoming',
    ]);
    expect(states('ASSIGNED')).toEqual([
      'received:done',
      'payment:done',
      'assignment:done',
      'work:current',
      'done:upcoming',
    ]);
    expect(states('IN_PROGRESS')).toEqual(states('ASSIGNED'));
    expect(states('COMPLETED')).toEqual([
      'received:done',
      'payment:done',
      'assignment:done',
      'work:done',
      'done:done',
    ]);
  });

  it('gives times only to the steps the server sent a time for, and only once they are done', () => {
    const steps = ticketTimeline({ status: 'COMPLETED', ...T });
    const times = Object.fromEntries(steps.map((s) => [s.key, s.time]));
    expect(times).toEqual({
      received: T.createdAt,
      payment: T.paidAt,
      assignment: null, // the tracking answer has no assignment time
      work: null,
      done: T.completedAt,
    });
    const open = ticketTimeline({ status: 'IN_PROGRESS', ...T });
    expect(open.find((s) => s.key === 'done').time).toBeNull();
  });

  it('shows a timed-out ticket as a problem followed by the refund to come', () => {
    expect(states('TIMED_OUT', { completedAt: null })).toEqual([
      'received:done',
      'payment:done',
      'timeout:problem',
      'refund:upcoming',
    ]);
  });

  it('follows a refund through pending, done and failed', () => {
    expect(states('REFUND_PENDING')).toEqual([
      'received:done',
      'payment:done',
      'timeout:done',
      'refund:current',
    ]);
    expect(states('REFUNDED')).toEqual([
      'received:done',
      'payment:done',
      'timeout:done',
      'refund:done',
    ]);
    expect(states('REFUND_FAILED')).toEqual([
      'received:done',
      'payment:done',
      'timeout:done',
      'refund:problem',
    ]);
  });

  it('does not invent a timeout or payment step the ticket never had', () => {
    expect(states('REFUND_PENDING', { timedOutAt: null, paidAt: null })).toEqual([
      'received:done',
      'refund:current',
    ]);
  });

  it('ends a cancelled ticket early, without a payment step when it was never paid', () => {
    expect(states('CANCELLED', { paidAt: null })).toEqual(['received:done', 'cancelled:stopped']);
  });

  it('shows only what is certain for a status it does not know', () => {
    expect(states('SOMETHING_NEW')).toEqual(['received:done', 'payment:done']);
  });

  it('has a step for every status the server can send', () => {
    for (const status of SERVER_STATUSES) {
      expect(ticketTimeline({ status, ...T }).length).toBeGreaterThan(1);
    }
  });

  it('never repeats the exact text of a status label, so the page stays unambiguous', () => {
    const labels = Object.values(TICKET_STATUS).map((info) => info.label);
    for (const status of SERVER_STATUSES) {
      for (const item of ticketTimeline({ status, ...T })) {
        expect(labels).not.toContain(item.label);
      }
    }
  });
});

describe('formatDateTime', () => {
  it('uses Riyadh time and Latin digits', () => {
    // 10:00 UTC is 13:00 in Riyadh.
    const text = formatDateTime('2026-11-29T10:00:00.000Z');

    expect(text).toMatch(/29/);
    expect(text).toMatch(/1:00/);
    expect(text).not.toMatch(/[٠-٩]/);
  });

  it('answers an empty text for a broken value', () => {
    expect(formatDateTime('not a date')).toBe('');
  });
});
