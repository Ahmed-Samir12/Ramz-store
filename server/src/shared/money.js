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
