// Store Saudi mobile numbers in international format without "+".
// Examples:
// 0501234567       -> 966501234567
// 501234567        -> 966501234567
// +966501234567    -> 966501234567
// 00966501234567   -> 966501234567
// Arabic digits are accepted too.

function toLatinDigits(value) {
  return value.replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);

    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    return String(code - 0x06f0);
  });
}

export function normalizeSaudiMobile(input) {
  if (typeof input !== 'string') return null;

  let digits = toLatinDigits(input.trim()).replace(/[\s\-().]/g, '');

  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('966')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);

  return /^5\d{8}$/.test(digits) ? `966${digits}` : null;
}
