import { describe, expect, it } from 'vitest';
import {
  buildWhatsAppLink,
  cleanText,
  completedMessage,
  priceText,
  serviceAddedMessage,
  serviceUrl,
  whatsAppNumber,
} from '../src/shared/whatsapp.js';

// T5.1 (ADR-012, ADR-036, plan m5 section 8 decision 1).
const sample = {
  customerName: 'أحمد',
  serviceName: 'تصوير مستندات',
  publicCode: 'RZ-ABCD2345',
  branchName: 'فرع الغروب',
};

describe('completedMessage', () => {
  it('names the customer, service, code and branch', () => {
    const text = completedMessage(sample);
    for (const part of ['أحمد', 'تصوير مستندات', 'RZ-ABCD2345', 'فرع الغروب']) {
      expect(text).toContain(part);
    }
  });

  it('never contains a phone number or a price', () => {
    const text = completedMessage(sample);
    expect(text).not.toMatch(/966|\d{9}/);
    expect(text).not.toMatch(/ريال|SAR|\d+\.\d{2}/);
  });

  it('stays short even for very long names', () => {
    const text = completedMessage({
      customerName: 'ن'.repeat(5000),
      serviceName: 'خ'.repeat(5000),
      publicCode: 'RZ-ABCD2345',
      branchName: 'ف'.repeat(5000),
    });
    expect(text.length).toBeLessThanOrEqual(500);
  });

  it.each([
    ['line breaks', 'أحمد\nRZ-FAKE0000 جاهزة\r\n'],
    ['NUL and other controls', 'أحمد\u0000\u0007\u001b[31m'],
    ['a right-to-left override', 'أحمد‮evil'],
    ['isolates and marks', '⁦أحمد⁩‏؜'],
  ])('removes %s from every part', (_name, hostile) => {
    const text = completedMessage({
      customerName: hostile,
      serviceName: hostile,
      publicCode: 'RZ-ABCD2345',
      branchName: hostile,
    });
    expect(text).not.toMatch(/[\p{Cc}؜‎‏‪-‮⁦-⁩]/u);
    expect(text).toContain('أحمد');
  });

  it('treats missing parts as empty, not as "undefined"', () => {
    const text = completedMessage({ publicCode: 'RZ-ABCD2345' });
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('null');
  });
});

describe('cleanText', () => {
  it('collapses whitespace and trims', () => {
    expect(cleanText('  a \t\n  b  ')).toBe('a b');
  });

  it('keeps Arabic letters and digits', () => {
    expect(cleanText('فرع ١٢ الغروب')).toBe('فرع ١٢ الغروب');
  });
});

describe('whatsAppNumber', () => {
  it.each([
    ['0501234567', '966501234567'],
    ['501234567', '966501234567'],
    ['966501234567', '966501234567'],
    ['+966501234567', '966501234567'],
    ['00966501234567', '966501234567'],
    [' 050 123 4567 ', '966501234567'],
    ['+966-50-123-4567', '966501234567'],
    ['(050) 123.4567', '966501234567'],
    ['٠٥٠١٢٣٤٥٦٧', '966501234567'], // Arabic-Indic digits
    ['۰۵۰۱۲۳۴۵۶۷', '966501234567'], // Persian digits
    ['+٩٦٦٥٠١٢٣٤٥٦٧', '966501234567'],
    // Documented quirk of shared/phone.js: 966 followed by the national 0 is still the same mobile.
    ['9660501234567', '966501234567'],
    // Separators are removed before the prefix is read, so a stray dash after "+" is still the same mobile.
    ['+-966501234567', '966501234567'],
  ])('normalizes %j to %s', (input, expected) => {
    expect(whatsAppNumber(input)).toBe(expected);
  });

  it.each([
    '966401234567', // not a mobile (must start with 5)
    '0111234567', // landline
    '96650123456', // too short
    '9665012345678', // too long
    '05012345678',
    '+1 650 253 0000', // not Saudi
    '966 501234567 1',
    '966501234567/evil',
    '966501234567?x=1',
    '966501234567#x',
    'evil.com#966501234567',
    'https://evil.com/966501234567',
    '9665O1234567', // letter O
    '++966501234567',
    '',
    '   ',
    '5'.repeat(33),
    `0501234567${' '.repeat(40)}`, // over the input cap even though the digits are fine
    'x'.repeat(1_000_000),
    null,
    undefined,
    966501234567,
    {},
  ])('refuses %j', (input) => {
    expect(whatsAppNumber(input)).toBeNull();
  });
});

describe('buildWhatsAppLink', () => {
  it('opens a chat with the number and the encoded text', () => {
    const message = completedMessage(sample);
    const link = buildWhatsAppLink({ phone: '966501234567', message });

    const url = new URL(link);
    expect(url.origin).toBe('https://wa.me');
    expect(url.pathname).toBe('/966501234567');
    expect(url.searchParams.get('text')).toBe(message);
    expect([...url.searchParams.keys()]).toEqual(['text']);
  });

  it('normalizes the phone before building the link', () => {
    for (const phone of ['0501234567', '+966 50 123 4567', '٠٥٠١٢٣٤٥٦٧']) {
      expect(new URL(buildWhatsAppLink({ phone, message: 'x' })).pathname).toBe('/966501234567');
    }
  });

  it('percent-encodes characters that would break out of the text parameter', () => {
    const link = buildWhatsAppLink({ phone: '966501234567', message: 'a&b#c?d e\nf%g' });
    const query = link.split('?')[1];
    expect(query).toBe('text=a%26b%23c%3Fd%20e%0Af%25g');
    expect(new URL(link).hash).toBe('');
  });

  it.each([
    ['&text=other', 'a&text=other'],
    ['a fragment', 'a#frag'],
    ['a second query', 'a?b=c'],
    ['markup', '<script>alert(1)</script>'],
    ['a full URL', 'https://evil.com/?x=1'],
  ])('keeps %s inside the one text parameter', (_name, message) => {
    const url = new URL(buildWhatsAppLink({ phone: '0501234567', message }));
    expect(url.host).toBe('wa.me');
    expect(url.pathname).toBe('/966501234567');
    expect(url.hash).toBe('');
    expect([...url.searchParams.keys()]).toEqual(['text']);
    expect(url.searchParams.get('text')).toBe(message);
  });

  it('a hostile customer name inside the message never changes the link target', () => {
    const message = completedMessage({
      ...sample,
      customerName: '"><a href=https://evil.com>x</a>&phone=966500000000#',
    });
    const url = new URL(buildWhatsAppLink({ phone: '966501234567', message }));
    expect(url.origin).toBe('https://wa.me');
    expect(url.pathname).toBe('/966501234567');
    expect([...url.searchParams.keys()]).toEqual(['text']);
  });

  it('cuts the text to 500 characters', () => {
    const url = new URL(buildWhatsAppLink({ phone: '966501234567', message: 'م'.repeat(2000) }));
    expect(url.searchParams.get('text')).toHaveLength(500);
  });

  it.each(['966401234567', '', null, undefined, 'evil.com', '9665012345678'])(
    'gives no link for %j',
    (phone) => {
      expect(buildWhatsAppLink({ phone, message: 'x' })).toBeNull();
    },
  );
});

// ADR-066: telling a customer that the service they asked for now exists.
describe('service-added message (ADR-066)', () => {
  const base = 'https://ramz.example';

  it('builds the public service URL from BASE_URL and a catalog slug only', () => {
    expect(serviceUrl(base, 'driving-licence')).toBe('https://ramz.example/s/driving-licence');
    for (const slug of [
      '../admin',
      'a/b',
      'x?y=1',
      'x#y',
      '//evil.example',
      'UPPER',
      '',
      'a--b',
      'x'.repeat(61),
      null,
    ]) {
      expect(serviceUrl(base, slug), String(slug)).toBeNull();
    }
  });

  it('formats prices from integer halalas, with the unit label', () => {
    expect(priceText({ priceHalalas: 7500, priceUnitLabel: null })).toBe('75.00 ريال');
    expect(priceText({ priceHalalas: 15005, priceUnitLabel: 'للعقد' })).toBe('150.05 ريال للعقد');
    expect(priceText({ priceHalalas: 0, priceUnitLabel: null })).toBe('');
  });

  it('contains the name, service, price and link; cleans control and bidi characters', () => {
    const text = serviceAddedMessage({
      customerName: 'سارة\u202E\nسطر',
      serviceName: 'تجديد الرخصة',
      priceText: '75.00 ريال',
      serviceUrl: 'https://ramz.example/s/renew',
    });
    expect(text).toContain('مرحباً سارة سطر،');
    expect(text).toContain('تجديد الرخصة');
    expect(text).toContain('75.00 ريال');
    expect(text).toContain('https://ramz.example/s/renew');
    expect(text).toContain('شكراً لاختيارك شركة الرمز الرقمية.');
    expect(text).not.toMatch(/[\u202A-\u202E\n]/u);
  });

  it('keeps the link whole even with the longest allowed name and service', () => {
    const url = `https://ramz.example/s/${'a'.repeat(60)}`;
    const text = serviceAddedMessage({
      customerName: 'ا'.repeat(80),
      serviceName: 'خ'.repeat(120),
      priceText: '999999.99 ريال للعقد الواحد',
      serviceUrl: url,
    });
    expect(text).toContain(url);
    expect(text.length).toBeLessThanOrEqual(500);
  });

  it('a customer-typed phone cannot change the WhatsApp host or path', () => {
    const message = serviceAddedMessage({
      customerName: 'x',
      serviceName: 'y',
      priceText: '1',
      serviceUrl: 'https://ramz.example/s/y',
    });
    for (const phone of [
      '0501234567@evil.example',
      '0501234567/../x',
      '0501234567?a=1',
      'https://evil.example',
    ]) {
      expect(buildWhatsAppLink({ phone, message })).toBeNull();
    }
    const url = new URL(buildWhatsAppLink({ phone: '0501234567', message: 'a&b=c#d' }));
    expect(url.host).toBe('wa.me');
    expect([...url.searchParams.keys()]).toEqual(['text']);
    expect(url.searchParams.get('text')).toBe('a&b=c#d');
    expect(url.hash).toBe('');
  });
});
