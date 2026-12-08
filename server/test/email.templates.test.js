import { describe, expect, it } from 'vitest';
import {
  BRAND,
  EMAIL_KINDS,
  TemplateError,
  escapeHtml,
  formatSar,
  maskEmail,
  render,
} from '../src/modules/notifications/email.templates.js';

const data = (over = {}) => ({
  customerName: 'سارة',
  publicCode: 'RZ-ABCD2345',
  serviceName: 'تصوير مستندات',
  branchName: 'فرع العليا',
  amountHalalas: 12345,
  ...over,
});
const opts = { trackUrl: 'https://ramz.example/track' };

describe('email templates (T5.4)', () => {
  // ADR-047 added the two staff kinds (the user asked for email-change verification).
  it('knows the five kinds the outbox holds', () => {
    expect(EMAIL_KINDS).toEqual([
      'BOOKING_CONFIRMED',
      'TICKET_TIMED_OUT',
      'TICKET_REFUNDED',
      'STAFF_EMAIL_CONFIRM',
      'STAFF_EMAIL_CHANGE_NOTICE',
    ]);
  });

  it.each(['BOOKING_CONFIRMED', 'TICKET_TIMED_OUT', 'TICKET_REFUNDED'])(
    '%s renders Arabic RTL HTML and a plain-text part with the same facts',
    (kind) => {
      const out = render(kind, data(), opts);
      expect(out.subject).toContain('RZ-ABCD2345');
      expect(out.subject).toContain(BRAND);
      expect(out.html).toMatch(/^<!DOCTYPE html><html lang="ar" dir="rtl">/);
      for (const part of [out.html, out.text]) {
        expect(part).toContain('سارة');
        expect(part).toContain('RZ-ABCD2345');
        expect(part).toContain('تصوير مستندات');
        expect(part).toContain('فرع العليا');
        expect(part).toContain('123.45 ر.س');
        expect(part).toContain('https://ramz.example/track');
      }
      expect(out.text).not.toMatch(/<[a-z]/i);
    },
  );

  it('escapes every value typed by a customer or an admin', () => {
    const out = render(
      'BOOKING_CONFIRMED',
      data({
        customerName: '<script>alert(1)</script>',
        serviceName: '"><img src=x onerror=alert(1)>',
        branchName: "O'Brien & Sons",
      }),
      opts,
    );
    expect(out.html).not.toContain('<script>');
    expect(out.html).not.toContain('<img');
    expect(out.html).toContain('&lt;script&gt;');
    expect(out.html).toContain('O&#39;Brien &amp; Sons');
    expect(out.subject).not.toContain('<');
  });

  it('strips bidi and control characters, so a name cannot reorder or break lines', () => {
    const out = render(
      'TICKET_REFUNDED',
      data({ customerName: 'سارة‮‏evil\r\nBcc: x@example.com' }),
      opts,
    );
    expect(out.text).not.toMatch(/[‪-‮⁦-⁩‎‏]/);
    expect(out.html).not.toMatch(/[‪-‮⁦-⁩‎‏]/);
    expect(out.text.split('\n').some((line) => line.startsWith('Bcc:'))).toBe(false);
    expect(out.subject).not.toMatch(/[\r\n]/);
  });

  it('greets a customer with an empty name politely', () => {
    expect(render('BOOKING_CONFIRMED', data({ customerName: '  ' }), opts).text).toContain(
      'عميلنا العزيز',
    );
  });

  it.each([
    ['unknown kind', 'NEWSLETTER', data(), 'unknown_kind'],
    ['a bad code', 'BOOKING_CONFIRMED', data({ publicCode: 'RZ-1\r\nBcc' }), 'invalid_data'],
    ['a float amount', 'BOOKING_CONFIRMED', data({ amountHalalas: 1.5 }), 'invalid_data'],
    ['a negative amount', 'BOOKING_CONFIRMED', data({ amountHalalas: -1 }), 'invalid_data'],
    ['a missing field', 'BOOKING_CONFIRMED', { publicCode: 'RZ-ABCD2345' }, 'invalid_data'],
    ['no data', 'BOOKING_CONFIRMED', null, 'invalid_data'],
  ])('refuses %s with a TemplateError that does not repeat the data', (_, kind, value, reason) => {
    let error;
    try {
      render(kind, value, opts);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(TemplateError);
    expect(error.reason).toBe(reason);
    expect(error.message).not.toContain('سارة');
  });

  it('formats halalas with integer arithmetic', () => {
    expect(formatSar(0)).toBe('0.00 ر.س');
    expect(formatSar(5)).toBe('0.05 ر.س');
    expect(formatSar(100)).toBe('1.00 ر.س');
    expect(formatSar(2_147_483_647)).toBe('21474836.47 ر.س');
  });

  it('escapes the five HTML characters', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });
});

describe('staff email-change templates (ADR-047)', () => {
  const token = 'abcDEF123_-'.padEnd(43, 'x');

  it('the confirmation link is built from the server origin, with the token in the fragment only', () => {
    const out = render('STAFF_EMAIL_CONFIRM', { fullName: 'سارة', token }, opts);
    const link = `https://ramz.example/me/confirm-email#token=${token}`;
    expect(out.text).toContain(link);
    expect(out.html).toContain(`href="${link}"`);
    expect(out.subject).toContain(BRAND);
    expect(out.html).toMatch(/^<!DOCTYPE html><html lang="ar" dir="rtl">/);
    expect(out.text).not.toMatch(/<[a-z]/i);
    // The query string never carries it (servers and proxies log query strings).
    expect(out.html).not.toContain('?token');
  });

  it('refuses a token that is not 43 base64url characters, and any extra field such as a URL', () => {
    for (const bad of ['short', `${token}"><script>`, 'x'.repeat(42) + '/']) {
      expect(() => render('STAFF_EMAIL_CONFIRM', { fullName: 'س', token: bad }, opts)).toThrow(
        TemplateError,
      );
    }
    // A stored link is ignored: only the token is read, the link is always ours.
    const out = render(
      'STAFF_EMAIL_CONFIRM',
      { fullName: 'س', token, confirmUrl: 'https://evil.example/' },
      opts,
    );
    expect(out.html).not.toContain('evil.example');
  });

  it('escapes the name and shows only the masked new address in the notice', () => {
    const out = render(
      'STAFF_EMAIL_CHANGE_NOTICE',
      { fullName: '<img src=x onerror=alert(1)>', maskedEmail: maskEmail('newbox@example.test') },
      opts,
    );
    expect(out.html).not.toContain('<img');
    expect(out.html).toContain('&lt;img');
    expect(out.text).toContain('n***@example.test');
    expect(out.text).not.toContain('newbox');
    expect(out.html).not.toContain('/me/confirm-email');
  });

  it('a staff kind with customer data is a template error, not a crash', () => {
    expect(() => render('STAFF_EMAIL_CONFIRM', data(), opts)).toThrow(TemplateError);
  });
});
