import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/shared/logger.js';

describe('logger and booking personal data (camelCase names)', () => {
  it('redacts customer and answer fields at the top level and one level down', () => {
    const lines = [];
    const output = new Writable({
      write(chunk, encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const secrets = [
      'محمد-سري',
      '966501234567',
      'secret@example.com',
      'تفاصيل-سرية',
      '3f6c1f0e-8a52',
    ];

    createLogger('info', output).info(
      {
        fullName: secrets[0],
        customerPhone: secrets[1],
        customerEmail: secrets[2],
        details: { notes: secrets[3] },
        idempotencyKey: secrets[4],
        input: { fullName: secrets[0], customerPhone: secrets[1], customerEmail: secrets[2] },
      },
      'test',
    );

    const text = lines.join('');
    for (const secret of secrets) expect(text).not.toContain(secret);
    expect(text).toContain('[redacted]');
  });
});
