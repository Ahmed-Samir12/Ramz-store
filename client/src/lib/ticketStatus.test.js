import { describe, expect, it } from 'vitest';
import { formatDateTime } from './format.js';
import { TICKET_STATUS, statusInfo, ticketTimes } from './ticketStatus.js';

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

describe('ticketTimes', () => {
  const base = {
    createdAt: '2026-11-29T10:00:00.000Z',
    expiresAt: null,
    paidAt: null,
    dueAt: null,
  };

  it('lists only the times that exist, in order', () => {
    const times = ticketTimes({
      ...base,
      status: 'COMPLETED',
      paidAt: '2026-11-29T10:05:00.000Z',
      completedAt: '2026-11-29T12:00:00.000Z',
    });

    expect(times.map((t) => t.label)).toEqual(['تاريخ الطلب', 'تاريخ الدفع', 'تاريخ الاكتمال']);
  });

  it('shows the deadline only while the work is open', () => {
    const dueAt = '2026-11-30T10:05:00.000Z';

    expect(ticketTimes({ ...base, status: 'IN_PROGRESS', dueAt }).map((t) => t.label)).toContain(
      'الموعد النهائي للتنفيذ',
    );
    expect(ticketTimes({ ...base, status: 'COMPLETED', dueAt }).map((t) => t.label)).not.toContain(
      'الموعد النهائي للتنفيذ',
    );
  });

  it('shows when an unpaid ticket will be cancelled', () => {
    const times = ticketTimes({ ...base, status: 'UNPAID', expiresAt: '2026-11-29T10:30:00.000Z' });

    expect(times.map((t) => t.label)).toContain('يُلغى تلقائياً إن لم يُدفع قبل');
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
