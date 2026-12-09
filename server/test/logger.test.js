import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger, serializeError } from '../src/shared/logger.js';

describe('logger', () => {
  it('removes personal data and credentials from log lines', () => {
    const lines = [];
    const output = new Writable({
      write(chunk, encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    createLogger('info', output).info(
      {
        phone: '0501234567',
        customer: { email: 'client@example.com', national_id: '1234567890' },
        req: { headers: { cookie: 'rz.sid=abc', authorization: 'Bearer secret' } },
        payment: { secret_token: 'whsec_123' },
        toEmail: 'outbox@example.com',
        claim: { toEmail: 'claim@example.com', templateData: { customerName: 'سارة' } },
        settings: { apiKey: 're_live_key' },
        // T8.1: staff password names that were missing from the list.
        body: { currentPassword: 'old-pass-1', newPassword: 'new-pass-2' },
        result: { temporaryPassword: 'temp-pass-3', passwordHash: '$argon2id$hash-4' },
        newPassword: 'top-level-5',
      },
      'test',
    );
    const text = lines.join('');
    for (const value of [
      '0501234567',
      'client@example.com',
      '1234567890',
      'rz.sid=abc',
      'Bearer secret',
      'whsec_123',
      'outbox@example.com',
      'claim@example.com',
      'سارة',
      're_live_key',
      'old-pass-1',
      'new-pass-2',
      'temp-pass-3',
      '$argon2id$hash-4',
      'top-level-5',
    ]) {
      expect(text).not.toContain(value);
    }
    expect(text).toContain('[redacted]');
  });
});

describe('serializeError', () => {
  it('hides the message of Prisma errors because it can contain request data', () => {
    const error = Object.assign(
      new Error('Invalid prisma.customer.create() invocation: phone: "0501234567"'),
      {
        name: 'PrismaClientKnownRequestError',
        code: 'P2002',
        meta: { modelName: 'Customer', target: ['phone'], secret: 'x' },
      },
    );
    const text = JSON.stringify(serializeError(error));
    expect(text).not.toContain('0501234567');
    expect(text).not.toContain('"secret"');
    expect(text).toContain('P2002');
    expect(text).toContain('Customer');
  });

  it('keeps normal details for other errors', () => {
    const result = serializeError(new TypeError('bad input'));
    expect(result.message).toBe('bad input');
    expect(result.type).toBe('TypeError');
  });
});
