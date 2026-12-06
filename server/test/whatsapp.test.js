import { describe, expect, it } from 'vitest';
import { buildWhatsAppLink, completedMessage } from '../src/shared/whatsapp.js';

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
});

describe('buildWhatsAppLink', () => {
  it('opens a chat with the number and the encoded text', () => {
    const message = completedMessage(sample);
    const link = buildWhatsAppLink({ phone: '966501234567', message });

    const url = new URL(link);
    expect(url.origin).toBe('https://wa.me');
    expect(url.pathname).toBe('/966501234567');
    expect(url.searchParams.get('text')).toBe(message);
  });

  it('percent-encodes characters that would break out of the text parameter', () => {
    const link = buildWhatsAppLink({ phone: '966501234567', message: 'a&b#c?d e\nf%g' });
    const query = link.split('?')[1];
    expect(query).toBe('text=a%26b%23c%3Fd%20e%0Af%25g');
    expect(new URL(link).hash).toBe('');
  });

  it.each([
    '0501234567', // not normalized (the booking stores 966...)
    '+966501234567',
    '966401234567', // not a mobile (must start with 5)
    '96650123456', // too short
    '9665012345678', // too long
    '٩٦٦٥٠١٢٣٤٥٦٧', // Arabic digits
    '966 501234567',
    '966501234567/evil',
    '966501234567?x=1',
    'evil.com#966501234567',
    '',
    null,
    undefined,
    966501234567,
  ])('gives no link for the stored value %j', (phone) => {
    expect(buildWhatsAppLink({ phone, message: 'x' })).toBeNull();
  });
});
