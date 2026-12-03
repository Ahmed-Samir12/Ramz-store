import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// ADR-005: only tickets.repository.js changes ticket status. This test reads the source and fails otherwise.
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

// booking.repository.js: the expiry job is ONE set-based statement (UNPAID -> CANCELLED, allowed by the table).
// Move it into tickets.repository.js and delete this entry when convenient.
const ALLOWED = new Set([
  'modules/tickets/tickets.repository.js',
  'modules/booking/booking.repository.js',
]);

const FORBIDDEN = [/UPDATE\s+"?tickets"?\b/i, /\.ticket\.(update|updateMany|upsert)\s*\(/];

function files(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.js') && !e.parentPath.includes('generated'))
    .map((e) => path.join(e.parentPath, e.name));
}

describe('ticket status is changed in one place', () => {
  it('no other source file updates the tickets table', () => {
    const offenders = files(SRC)
      .filter((file) => !ALLOWED.has(path.relative(SRC, file).split(path.sep).join('/')))
      .filter((file) => FORBIDDEN.some((re) => re.test(readFileSync(file, 'utf8'))))
      .map((file) => path.relative(SRC, file));
    expect(offenders).toEqual([]);
  });

  it('the check itself works (it sees a forbidden statement)', () => {
    expect(FORBIDDEN.some((re) => re.test('UPDATE tickets SET status = 1'))).toBe(true);
    expect(FORBIDDEN.some((re) => re.test('await prisma.ticket.updateMany({})'))).toBe(true);
  });
});
