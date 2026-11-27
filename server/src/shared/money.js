import { PG_INT_MAX } from './schemas.js';

// Money is stored as integer halalas (1 SAR = 100 halalas). Admins type riyals, for example "25.50".
// The conversion is done on the TEXT, never with floating point: 0.1 + 0.2 is not 0.3 in JavaScript,
// and a price must never be off by a halala.
const PRICE = /^(\d{1,6})(?:\.(\d{1,2}))?$/;

// "25" -> 2500, "25.5" -> 2550, "25.50" -> 2550, "0.05" -> 5.
// Returns null for anything else ("25.555", "-1", "1e3", "", "٢٥", "25,50"). Maximum is 999999.99.
export function riyalsToHalalas(input) {
  const match = PRICE.exec(String(input).trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

// A ticket total is `unit price x quantity`, in integer halalas, and it is computed ONLY on the server: a total
// sent by the browser is never used. Returns null when the quantity is not a positive integer or the result does
// not fit the `tickets.price_halalas` column (a 32-bit integer), so the caller can answer 400 instead of letting
// Postgres fail with an overflow.
export function totalHalalas(unitHalalas, quantity) {
  if (!Number.isSafeInteger(unitHalalas) || unitHalalas < 0) return null;
  if (!Number.isSafeInteger(quantity) || quantity < 1) return null;
  const total = unitHalalas * quantity;
  return Number.isSafeInteger(total) && total <= PG_INT_MAX ? total : null;
}
