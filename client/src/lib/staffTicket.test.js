import { describe, expect, it } from 'vitest';
import { answerText, isOpen, safeWhatsAppUrl, staffStatus } from './staffTicket.js';

describe('staffStatus', () => {
  it('uses the employee wording for the statuses an employee works with', () => {
    expect(staffStatus('ASSIGNED').label).toBe('بانتظار البدء');
    expect(staffStatus('IN_PROGRESS').label).toBe('قيد التنفيذ');
    expect(staffStatus('COMPLETED').tone).toBe('ok');
  });

  it('falls back to the customer wording, and to something sensible for a status it does not know', () => {
    expect(staffStatus('REFUNDED').label).toBe('تم استرداد المبلغ');
    expect(staffStatus('SOMETHING_NEW').label).toBe('قيد المعالجة');
  });
});

describe('isOpen', () => {
  it('is true only while the employee still has work to do', () => {
    expect(isOpen('ASSIGNED')).toBe(true);
    expect(isOpen('IN_PROGRESS')).toBe(true);
    expect(isOpen('COMPLETED')).toBe(false);
    expect(isOpen('TIMED_OUT')).toBe(false);
  });
});

describe('answerText', () => {
  it('shows checkboxes as yes or no, numbers and text as they are, and blanks as a dash', () => {
    expect(answerText(true)).toBe('نعم');
    expect(answerText(false)).toBe('لا');
    expect(answerText(3)).toBe('3');
    expect(answerText('نص')).toBe('نص');
    expect(answerText(null)).toBe('—');
    expect(answerText('')).toBe('—');
  });

  it('shows markup as text (React escapes it; nothing is interpreted here)', () => {
    expect(answerText('<script>alert(1)</script>')).toBe('<script>alert(1)</script>');
  });
});

describe('safeWhatsAppUrl', () => {
  it('follows only links to WhatsApp', () => {
    expect(safeWhatsAppUrl('https://wa.me/966501234567?text=x')).toBe(
      'https://wa.me/966501234567?text=x',
    );
    for (const bad of ['javascript:alert(1)', 'https://evil.example/', 'http://wa.me/1', null, 5]) {
      expect(safeWhatsAppUrl(bad)).toBeNull();
    }
  });
});
