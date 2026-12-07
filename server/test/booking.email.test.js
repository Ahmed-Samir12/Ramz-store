import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bookingEmail, createBookingBody } from '../src/modules/booking/booking.schemas.js';

// T5.6: the booking email. Required, normalised, RFC-reasonable, and nothing public can learn anything about an
// address from it (no enumeration).
const local64 = 'a'.repeat(64);
const label63 = 'b'.repeat(63);

describe('booking email (T5.6)', () => {
  it.each([
    ['  Sara.K@Example.COM  ', 'sara.k@example.com'],
    ['user+tag@example.com', 'user+tag@example.com'],
    ["o'brien@example.com", "o'brien@example.com"],
    [`${local64}@example.com`, `${local64}@example.com`],
    [`a@${label63}.com`, `a@${label63}.com`],
    [`a@${'c'.repeat(60)}.${'d'.repeat(60)}.${'e'.repeat(60)}.${'f'.repeat(60)}.sa`, null],
  ])('accepts %j', (input, expected) => {
    const r = bookingEmail.safeParse(input);
    expect(r.success).toBe(true);
    expect(r.data).toBe(expected ?? input.toLowerCase());
    expect(r.data.length).toBeLessThanOrEqual(254);
  });

  it.each([
    ['empty', ''],
    ['spaces only', '   '],
    ['no domain dot', 'a@b'],
    ['quoted local part', '"a b"@c.d'],
    ['header injection', 'x@y.z\r\nBcc: q@w.e'],
    ['line break inside', 'x@y.z\nq'],
    ['bidi control', 'u@ex.com‮'],
    ['65-character local part', `${'a'.repeat(65)}@example.com`],
    ['64-character domain label', `a@${'b'.repeat(64)}.com`],
    [
      'over 254 characters',
      `a@${'c'.repeat(63)}.${'d'.repeat(63)}.${'e'.repeat(63)}.${'f'.repeat(63)}.sa`,
    ],
    ['IP literal', 'user@[127.0.0.1]'],
    ['two dots', 'a..b@example.com'],
    ['leading dot', '.a@example.com'],
    ['two addresses', 'a@x.com,b@y.com'],
    ['display name', 'Sara <sara@example.com>'],
    ['Arabic local part', 'ساره@example.com'],
    ['Arabic domain (known limit)', 'user@مثال.السعودية'],
    ['punycode TLD (known limit)', 'user@xn--mgbh0fb.xn--mgberp4a5d4ar'],
    ['not a string', 42],
  ])('refuses %s', (_, input) => {
    expect(bookingEmail.safeParse(input).success).toBe(false);
  });

  it('is required in the booking body', () => {
    const body = {
      serviceSlug: 'copy',
      branchId: 1,
      fullName: 'سارة',
      phone: '0501234567',
      details: {},
    };
    expect(createBookingBody.safeParse(body).success).toBe(false);
    expect(createBookingBody.safeParse({ ...body, email: 'a@example.com' }).success).toBe(true);
  });

  it('no enumeration: only the notifications module reads the suppression list', () => {
    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
    const readers = readdirSync(src, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.js'))
      .map((e) => path.join(e.parentPath, e.name))
      .filter((file) => !file.includes(`${path.sep}generated${path.sep}`))
      .filter((file) => /email_suppressions|emailSuppression/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(src, file).split(path.sep).join('/'));
    expect(readers.sort()).toEqual([
      'modules/notifications/email.repository.js',
      'modules/tickets/admin-tickets.repository.js', // the admin flag (T5.6), behind admin guards
    ]);
  });
});
