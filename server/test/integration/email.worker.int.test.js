import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as repo from '../../src/modules/notifications/email.repository.js';
import { LEASE_MINUTES, MAX_ATTEMPTS } from '../../src/modules/notifications/email.policy.js';
import { attemptEmail, runEmailWorker } from '../../src/modules/notifications/email.service.js';
import { resetDb } from '../helpers/db.js';
import { createCatalog, createTicket } from '../helpers/fixtures.js';

// A fake provider that behaves like Resend's idempotency keys (docs read 2026-12-07): the first request with a key
// sends; a repeat with the same key and body returns the first answer and sends nothing; a repeat with a different
// body is a 409. `deliveries` counts emails that would reach an inbox; `calls` counts requests.
const fake = vi.hoisted(() => {
  const state = {
    calls: [],
    deliveries: [],
    keys: new Map(),
    before: null, // async (msg) => throws to fail the request before the provider accepts it
    after: null, // async (msg) => runs after the provider accepted it (simulate a crash/timeout on the way back)
  };
  return { state };
});
vi.mock('../../src/modules/notifications/email.provider.js', async (importOriginal) => {
  const real = await importOriginal();
  async function sendEmail(msg) {
    const { state } = fake;
    state.calls.push(msg);
    if (state.before) await state.before(msg);
    const body = JSON.stringify([msg.to, msg.subject, msg.html, msg.text]);
    const seen = state.keys.get(msg.idempotencyKey);
    if (seen) {
      if (seen.body !== body) {
        throw new real.ProviderError({ status: 409, name: 'invalid_idempotent_request' });
      }
      return { id: seen.id };
    }
    const id = `re_msg_${state.deliveries.length + 1}`;
    state.keys.set(msg.idempotencyKey, { body, id });
    state.deliveries.push(msg);
    if (state.after) await state.after(msg);
    return { id };
  }
  return { ...real, sendEmail };
});
const { ProviderError } = await import('../../src/modules/notifications/email.provider.js');

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
let seq = 0;

const templateData = (over = {}) => ({
  customerName: 'سارة',
  publicCode: 'RZ-ABCD2345',
  serviceName: 'تصوير',
  branchName: 'فرع',
  amountHalalas: 500,
  ...over,
});

function enqueue({ kind = 'BOOKING_CONFIRMED', data = templateData(), ...over } = {}) {
  seq += 1;
  return prisma.emailOutbox.create({
    data: { kind, toEmail: `c${seq}@example.com`, templateData: data, ...over },
  });
}
const row = (id) => prisma.emailOutbox.findUniqueOrThrow({ where: { id } });
const endLease = (id) =>
  prisma.emailOutbox.update({
    where: { id },
    data: { nextAttemptAt: new Date(Date.now() - 1000) },
  });
const minutesUntil = (date) => (date.getTime() - Date.now()) / MINUTE;

integrationDescribe('email outbox worker (T5.4) on a real database, provider mocked', () => {
  beforeEach(async () => {
    await resetDb();
    fake.state.calls.length = 0;
    fake.state.deliveries.length = 0;
    fake.state.keys.clear();
    fake.state.before = null;
    fake.state.after = null;
  });
  afterEach(async () => {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE email_outbox DROP CONSTRAINT IF EXISTS test_refuse_sent',
    );
  });

  it('sends a due email once, with the stable key and tags, and records the provider id', async () => {
    const e = await enqueue();
    expect(await runEmailWorker()).toMatchObject({ sent: 1, retry: 0, failed: 0, errors: 0 });

    const r = await row(e.id);
    expect(r).toMatchObject({ status: 'SENT', attempts: 1, lastErrorCode: null });
    expect(r.providerMessageId).toBe('re_msg_1');
    expect(r.sentAt).toBeInstanceOf(Date);
    expect(fake.state.deliveries).toHaveLength(1);
    const msg = fake.state.calls[0];
    expect(msg.idempotencyKey).toBe(`ramz-email-${e.id}`);
    expect(msg.to).toBe(e.toEmail);
    expect(msg.subject).toContain('RZ-ABCD2345');
    expect(msg.text).toContain('سارة');
    expect(msg.tags).toEqual([
      { name: 'kind', value: 'booking_confirmed' },
      { name: 'outbox_id', value: String(e.id) },
    ]);

    expect(await runEmailWorker()).toMatchObject({ sent: 0 });
    expect(fake.state.calls).toHaveLength(1);
  });

  it('leaves rows that are not due yet, and sends due rows oldest first', async () => {
    const later = await enqueue({ nextAttemptAt: new Date(Date.now() + HOUR) });
    const second = await enqueue({ nextAttemptAt: new Date(Date.now() - MINUTE) });
    const first = await enqueue({ nextAttemptAt: new Date(Date.now() - 2 * MINUTE) });
    await runEmailWorker();
    expect(fake.state.calls.map((m) => m.idempotencyKey)).toEqual([
      `ramz-email-${first.id}`,
      `ramz-email-${second.id}`,
    ]);
    expect((await row(later.id)).status).toBe('PENDING');
    expect((await row(later.id)).attempts).toBe(0);
  });

  it('retries a transient failure with a growing backoff and stops the run (no hammering)', async () => {
    const a = await enqueue();
    const b = await enqueue();
    fake.state.before = async () => {
      throw new ProviderError({ status: 503 });
    };

    expect(await runEmailWorker()).toMatchObject({ retry: 1, sent: 0 });
    expect(fake.state.calls).toHaveLength(1); // b was not tried in the same run
    let r = await row(a.id);
    expect(r).toMatchObject({ status: 'PENDING', attempts: 1, lastErrorCode: 'HTTP_503' });
    expect(minutesUntil(r.nextAttemptAt)).toBeGreaterThan(0.8);
    expect(minutesUntil(r.nextAttemptAt)).toBeLessThan(1.2);
    expect((await row(b.id)).attempts).toBe(0);

    await endLease(a.id);
    await prisma.emailOutbox.update({
      where: { id: b.id },
      data: { nextAttemptAt: new Date(Date.now() + HOUR) },
    });
    await runEmailWorker();
    r = await row(a.id);
    expect(r.attempts).toBe(2);
    expect(minutesUntil(r.nextAttemptAt)).toBeGreaterThan(1.8);
    expect(minutesUntil(r.nextAttemptAt)).toBeLessThan(2.2);

    fake.state.before = null;
    await endLease(a.id);
    await runEmailWorker();
    expect(await row(a.id)).toMatchObject({ status: 'SENT', attempts: 3, lastErrorCode: null });
    expect(fake.state.deliveries).toHaveLength(1);
  });

  it('waits as long as a 429 Retry-After asks', async () => {
    const e = await enqueue();
    fake.state.before = async () => {
      throw new ProviderError({ status: 429, name: 'rate_limit_exceeded', retryAfterSeconds: 600 });
    };
    await runEmailWorker();
    const r = await row(e.id);
    expect(r.lastErrorCode).toBe('HTTP_429_RATE_LIMIT_EXCEEDED');
    expect(minutesUntil(r.nextAttemptAt)).toBeGreaterThan(9.8);
    expect(minutesUntil(r.nextAttemptAt)).toBeLessThan(10.2);
  });

  it('marks a permanent failure FAILED at once and goes on with the next email', async () => {
    const bad = await enqueue();
    const good = await enqueue();
    fake.state.before = async (msg) => {
      if (msg.to === bad.toEmail)
        throw new ProviderError({ status: 422, name: 'invalid_parameter' });
    };
    expect(await runEmailWorker()).toMatchObject({ failed: 1, sent: 1 });
    expect(await row(bad.id)).toMatchObject({
      status: 'FAILED',
      attempts: 1,
      lastErrorCode: 'HTTP_422_INVALID_PARAMETER',
    });
    expect((await row(good.id)).status).toBe('SENT');
  });

  it('stops the run on a key/domain problem, keeps the row for later', async () => {
    const e = await enqueue();
    await enqueue();
    fake.state.before = async () => {
      throw new ProviderError({ status: 403, name: 'invalid_api_key' });
    };
    expect(await runEmailWorker()).toMatchObject({ retry: 1 });
    expect(fake.state.calls).toHaveLength(1);
    expect(await row(e.id)).toMatchObject({
      status: 'PENDING',
      lastErrorCode: 'HTTP_403_INVALID_API_KEY',
    });
  });

  it('gives up after MAX_ATTEMPTS: the last transient failure is FAILED', async () => {
    const e = await enqueue({ attempts: MAX_ATTEMPTS - 1 });
    fake.state.before = async () => {
      throw new ProviderError({ status: 0 });
    };
    await runEmailWorker();
    expect(await row(e.id)).toMatchObject({
      status: 'FAILED',
      attempts: MAX_ATTEMPTS,
      lastErrorCode: 'NETWORK',
    });
    await runEmailWorker();
    expect(fake.state.calls).toHaveLength(1);
  });

  it('closes a row whose last attempt crashed (attempts used up, lease over)', async () => {
    const e = await enqueue({ attempts: MAX_ATTEMPTS });
    expect(await runEmailWorker()).toMatchObject({ failed: 1 });
    expect(await row(e.id)).toMatchObject({
      status: 'FAILED',
      lastErrorCode: 'ATTEMPTS_EXHAUSTED',
    });
    expect(fake.state.calls).toHaveLength(0);
  });

  it('does not send a booking confirmation older than 24 h; old timeout/refund notices still go', async () => {
    const old = new Date(Date.now() - 25 * HOUR);
    const stale = await enqueue({ createdAt: old });
    const timeout = await enqueue({ kind: 'TICKET_TIMED_OUT', createdAt: old });
    const refund = await enqueue({ kind: 'TICKET_REFUNDED', createdAt: old });
    const fresh = await enqueue({ createdAt: new Date(Date.now() - 23 * HOUR) });
    await runEmailWorker();
    expect(await row(stale.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'STALE' });
    for (const e of [timeout, refund, fresh]) expect((await row(e.id)).status).toBe('SENT');
    expect(fake.state.calls.map((m) => m.to)).not.toContain(stale.toEmail);
  });

  // ADR-047: the staff confirmation row carries the raw token only until it is finished.
  it('sends a staff email-change link, then blanks its token; an old one is not sent and is blanked too', async () => {
    const token = 'T'.repeat(43);
    const data = { fullName: 'سارة', token };
    const fresh = await enqueue({ kind: 'STAFF_EMAIL_CONFIRM', data });
    const old = await enqueue({
      kind: 'STAFF_EMAIL_CONFIRM',
      data,
      createdAt: new Date(Date.now() - 25 * HOUR),
    });
    const notice = await enqueue({
      kind: 'STAFF_EMAIL_CHANGE_NOTICE',
      data: { fullName: 'سارة', maskedEmail: 's***@example.test' },
    });
    await runEmailWorker();

    expect(await row(fresh.id)).toMatchObject({ status: 'SENT', templateData: {} });
    expect(await row(old.id)).toMatchObject({
      status: 'FAILED',
      lastErrorCode: 'STALE',
      templateData: {},
    });
    // Other kinds keep their data until the retention job (ADR-042).
    expect((await row(notice.id)).templateData).toMatchObject({ maskedEmail: 's***@example.test' });
    const sent = fake.state.deliveries.find((m) => m.to === fresh.toEmail);
    expect(sent.text).toContain(`/me/confirm-email#token=${token}`);
    expect(fake.state.calls.map((m) => m.to)).not.toContain(old.toEmail);
  });

  it('fails bad template data and a bad address without calling the provider', async () => {
    const badData = await enqueue({ data: templateData({ amountHalalas: 'free' }) });
    const badCode = await enqueue({ data: templateData({ publicCode: 'nope' }) });
    const badAddress = await enqueue({ toEmail: 'not-an-address' });
    const injected = await enqueue({ toEmail: 'a@example.com\r\nBcc: x@example.com' });
    expect(await runEmailWorker()).toMatchObject({ failed: 4, sent: 0 });
    expect((await row(badData.id)).lastErrorCode).toBe('TEMPLATE_INVALID_DATA');
    expect((await row(badCode.id)).lastErrorCode).toBe('TEMPLATE_INVALID_DATA');
    expect((await row(badAddress.id)).lastErrorCode).toBe('INVALID_ADDRESS');
    expect((await row(injected.id)).lastErrorCode).toBe('INVALID_ADDRESS');
    expect(fake.state.calls).toHaveLength(0);
  });

  it('crash after the claim, before the send: the lease holds it, then one email goes', async () => {
    const e = await enqueue();
    const claim = await repo.claimNext(); // the process "dies" right here
    expect(claim).toMatchObject({ id: e.id, attempts: 1 });
    const leased = await row(e.id);
    expect(minutesUntil(leased.nextAttemptAt)).toBeGreaterThan(LEASE_MINUTES - 0.2);

    expect(await runEmailWorker()).toMatchObject({ sent: 0 }); // still leased: nobody touches it
    expect(fake.state.calls).toHaveLength(0);

    await endLease(e.id);
    await runEmailWorker();
    expect(await row(e.id)).toMatchObject({ status: 'SENT', attempts: 2 });
    expect(fake.state.deliveries).toHaveLength(1);
  });

  it('crash after the provider accepted, before we heard back: the retry does not send twice', async () => {
    const e = await enqueue();
    fake.state.after = async () => {
      fake.state.after = null;
      throw new Error('socket hang up'); // not a ProviderError: the worker treats it as unknown
    };
    expect(await runEmailWorker()).toMatchObject({ errors: 1, sent: 0 });
    expect(await row(e.id)).toMatchObject({ status: 'PENDING', attempts: 1 });
    expect(fake.state.deliveries).toHaveLength(1);

    await endLease(e.id);
    await runEmailWorker();
    expect(await row(e.id)).toMatchObject({
      status: 'SENT',
      attempts: 2,
      providerMessageId: 're_msg_1',
    });
    expect(fake.state.calls).toHaveLength(2);
    expect(new Set(fake.state.calls.map((m) => m.idempotencyKey)).size).toBe(1);
    expect(fake.state.deliveries).toHaveLength(1);
  });

  it('send succeeded but "mark SENT" failed: retried safely, one email, the first provider id', async () => {
    const e = await enqueue();
    fake.state.after = async () => {
      fake.state.after = null;
      // Make the next "mark SENT" fail in the database (any status but SENT is still allowed).
      await prisma.$executeRawUnsafe(
        `ALTER TABLE email_outbox ADD CONSTRAINT test_refuse_sent CHECK (status <> 'SENT') NOT VALID`,
      );
    };
    expect(await runEmailWorker()).toMatchObject({ errors: 1, sent: 0 });
    expect(await row(e.id)).toMatchObject({ status: 'PENDING', attempts: 1 });

    await prisma.$executeRawUnsafe('ALTER TABLE email_outbox DROP CONSTRAINT test_refuse_sent');
    expect(await runEmailWorker()).toMatchObject({ sent: 0 }); // still inside the lease
    await endLease(e.id);
    expect(await runEmailWorker()).toMatchObject({ sent: 1 });
    expect(await row(e.id)).toMatchObject({
      status: 'SENT',
      attempts: 2,
      providerMessageId: 're_msg_1',
    });
    expect(fake.state.deliveries).toHaveLength(1);
  });

  it('a template change between two attempts is FAILED for a human, not resent', async () => {
    const e = await enqueue();
    fake.state.after = async () => {
      fake.state.after = null;
      throw new Error('timeout');
    };
    await runEmailWorker();
    await prisma.emailOutbox.update({
      where: { id: e.id },
      data: {
        templateData: templateData({ serviceName: 'خدمة أخرى' }),
        nextAttemptAt: new Date(0),
      },
    });
    await runEmailWorker();
    expect(await row(e.id)).toMatchObject({
      status: 'FAILED',
      lastErrorCode: 'IDEMPOTENCY_PAYLOAD_CHANGED',
    });
    expect(fake.state.deliveries).toHaveLength(1);
  });

  it('a slow worker whose lease ended cannot finish the row (fenced on attempts)', async () => {
    const e = await enqueue();
    const slow = await repo.claimNext();
    await endLease(e.id);
    const fast = await repo.claimNext();
    expect(fast.attempts).toBe(slow.attempts + 1);

    expect(await repo.markSent(e.id, slow.attempts, 're_slow')).toBe(0);
    expect(await repo.markFailed(e.id, slow.attempts, 'X')).toBe(0);
    expect(await repo.scheduleRetry(e.id, slow.attempts, 1, 'X')).toBe(0);
    expect(await repo.markSent(e.id, fast.attempts, 're_fast')).toBe(1);
    expect(await row(e.id)).toMatchObject({ status: 'SENT', providerMessageId: 're_fast' });
  });

  it('attemptEmail on a claim that lost its lease still reports, without overwriting the owner', async () => {
    const e = await enqueue();
    const slow = await repo.claimNext();
    await endLease(e.id);
    await repo.claimNext(); // another worker owns attempt 2 now
    expect(await attemptEmail(slow)).toEqual({ result: 'sent' });
    expect(await row(e.id)).toMatchObject({
      status: 'PENDING',
      attempts: 2,
      providerMessageId: null,
    });
  });

  it('the database refuses impossible rows (CHECK constraints)', async () => {
    await expect(enqueue({ attempts: -1 })).rejects.toThrow();
    await expect(enqueue({ status: 'SENT' })).rejects.toThrow(); // SENT needs sent_at
    const e = await enqueue();
    await prisma.emailOutbox.update({ where: { id: e.id }, data: { providerMessageId: 're_dup' } });
    await expect(enqueue({ providerMessageId: 're_dup' })).rejects.toThrow();
  });

  describe('developer send test helpers', () => {
    it('claims only the given row, never another queued email', async () => {
      const other = await enqueue({ nextAttemptAt: new Date(Date.now() - HOUR) }); // older and due
      const id = await repo.insertTestEmail({
        kind: 'TICKET_REFUNDED',
        toEmail: 'delivered@resend.dev',
        templateData: templateData(),
      });
      const claim = await repo.claimById(id);
      expect(claim).toMatchObject({ id, kind: 'TICKET_REFUNDED', attempts: 1, stale: false });
      expect(await attemptEmail(claim)).toEqual({ result: 'sent' });
      expect(fake.state.calls.map((m) => m.to)).toEqual(['delivered@resend.dev']);
      expect((await row(other.id)).attempts).toBe(0);
    });

    it('sending a test row again reuses the key: the provider does not deliver twice', async () => {
      const id = await repo.insertTestEmail({
        kind: 'BOOKING_CONFIRMED',
        toEmail: 'delivered@resend.dev',
        templateData: templateData(),
      });
      await attemptEmail(await repo.claimById(id));
      expect(await repo.resetTestEmail(id)).toBe(1);
      await attemptEmail(await repo.claimById(id));
      expect(fake.state.calls).toHaveLength(2);
      expect(fake.state.deliveries).toHaveLength(1);
      expect(await repo.readOutboxRow(id)).toMatchObject({
        status: 'SENT',
        attempts: 2,
        providerMessageId: 're_msg_1',
      });
    });

    it('never resets the email of a real ticket', async () => {
      const ticket = await createTicket(await createCatalog(), { status: 'PAID_UNASSIGNED' });
      const e = await enqueue({
        ticketId: ticket.id,
        status: 'SENT',
        sentAt: new Date(),
        attempts: 1,
      });
      expect(await repo.resetTestEmail(e.id)).toBe(0);
      expect(await row(e.id)).toMatchObject({ status: 'SENT', attempts: 1 });
    });
  });

  it('two claimers at once never get the same row (30 rounds)', async () => {
    for (let round = 0; round < 30; round += 1) {
      await prisma.emailOutbox.deleteMany();
      // Due one second ago: next_attempt_at is stored rounded to the millisecond, so a row inserted just now can be up
      // to 0.5 ms "in the future" for a claimer that starts at once (seen as a 4-of-5 flake; harmless in the worker,
      // whose next poll takes it). This test is about double claims, not about that half millisecond.
      for (let i = 0; i < 5; i += 1) await enqueue({ nextAttemptAt: new Date(Date.now() - 1000) });
      const claims = await Promise.all(Array.from({ length: 12 }, () => repo.claimNext()));
      const ids = claims.filter(Boolean).map((c) => c.id);
      expect(ids).toHaveLength(5);
      expect(new Set(ids).size).toBe(5);
    }
  }, 60_000);

  it('four workers at once deliver every email exactly once (30 rounds)', async () => {
    fake.state.before = () => new Promise((resolve) => setTimeout(resolve, 2)); // a slow provider
    for (let round = 0; round < 30; round += 1) {
      await prisma.emailOutbox.deleteMany();
      fake.state.calls.length = 0;
      fake.state.deliveries.length = 0;
      fake.state.keys.clear();
      for (let i = 0; i < 10; i += 1) await enqueue();
      await Promise.all([runEmailWorker(), runEmailWorker(), runEmailWorker(), runEmailWorker()]);
      // Requests, not just deliveries: without SKIP LOCKED two workers would both call the provider.
      const keys = fake.state.calls.map((m) => m.idempotencyKey);
      expect(keys).toHaveLength(10);
      expect(new Set(keys).size).toBe(10);
      expect(await prisma.emailOutbox.count({ where: { status: 'SENT', attempts: 1 } })).toBe(10);
    }
  }, 60_000);
});
