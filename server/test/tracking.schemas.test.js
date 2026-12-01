import { describe, expect, it } from 'vitest';
import { generateTicketCode } from '../src/modules/booking/ticket-code.js';
import { trackBody } from '../src/modules/tracking/tracking.schemas.js';

const parse = (body) => trackBody.safeParse(body);
const messages = (result) => result.error.issues.map((issue) => issue.message);

describe('tracking body', () => {
  it('accepts every code the booking module can generate', () => {
    for (let i = 0; i < 2000; i += 1) {
      const code = generateTicketCode();

      expect(parse({ publicCode: code, phone: '0501234567' }).data.publicCode).toBe(code);
    }
  });

  it('cleans the code: case, spaces and a missing hyphen', () => {
    for (const typed of ['rz-abcd2345', ' RZ-ABCD2345 ', 'RZABCD2345', 'rzabcd2345']) {
      expect(parse({ publicCode: typed, phone: '0501234567' }).data.publicCode).toBe('RZ-ABCD2345');
    }
  });

  it('rejects codes that cannot exist (wrong length, prefix or letters)', () => {
    const bad = [
      'RZ-ABCD234', // 7 characters
      'RZ-ABCD23456', // 9 characters
      'XX-ABCD2345',
      'RZ-ABCD2I45', // I is not in the alphabet
      'RZ-ABCD2045', // 0 is not in the alphabet
      'RZ-ABCD2O45', // O is not in the alphabet
      'RZ-ABCD2L45', // L is not in the alphabet
      '',
      "RZ-ABCD2345';--",
    ];

    for (const publicCode of bad) {
      const result = parse({ publicCode, phone: '0501234567' });

      expect(result.success).toBe(false);
      expect(messages(result)).toContain('invalid_ticket_code');
    }
  });

  it('turns every usual phone format into 966XXXXXXXXX, Arabic digits included', () => {
    for (const typed of [
      '0501234567',
      '501234567',
      '+966501234567',
      '00966501234567',
      '٠٥٠١٢٣٤٥٦٧',
    ]) {
      expect(parse({ publicCode: 'RZ-ABCD2345', phone: typed }).data.phone).toBe('966501234567');
    }
  });

  it('rejects phones that are not Saudi mobiles', () => {
    for (const phone of ['', '123', '0112345678', '05012345678', 'abc']) {
      const result = parse({ publicCode: 'RZ-ABCD2345', phone });

      expect(result.success).toBe(false);
      expect(messages(result)).toContain('invalid_saudi_mobile');
    }
  });

  it('refuses extra fields and missing fields', () => {
    expect(parse({ publicCode: 'RZ-ABCD2345', phone: '0501234567', extra: 1 }).success).toBe(false);
    expect(parse({ publicCode: 'RZ-ABCD2345' }).success).toBe(false);
    expect(parse({ phone: '0501234567' }).success).toBe(false);
  });
});
