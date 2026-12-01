// Money is stored and sent as integer halalas (1 SAR = 100 halalas). Dividing by 100 here is only for
// DISPLAY. Never compute with the result, and never send it back to the server.
// Latin digits (125.00) are used; ask the client if he prefers Arabic-Indic digits (change `nu-latn`).
const SAR = new Intl.NumberFormat('ar-SA-u-nu-latn', { style: 'currency', currency: 'SAR' });

// 12500 -> "125.00 ر.س."
export function formatSar(halalas) {
  return SAR.format(halalas / 100);
}

// A service's price with its unit when it has one: "1.50 ر.س. / للنسخة".
export function formatPrice({ priceHalalas, priceUnitLabel }) {
  if (priceHalalas === null || priceHalalas === undefined) return '';
  const price = formatSar(priceHalalas);
  return priceUnitLabel ? `${price} / ${priceUnitLabel}` : price;
}

// For the admin price field: 2550 -> "25.50". Done on the text, not with a float, like the server does.
export function halalasToRiyals(halalas) {
  const whole = Math.floor(halalas / 100);
  const part = String(halalas % 100).padStart(2, '0');
  return `${whole}.${part}`;
}

// A moment from the server (an ISO string) as the office's local date and time: "29 نوفمبر 2026، 8:30 م".
// Riyadh time on purpose, whatever the visitor's device says. Gregorian calendar and Latin digits, like formatSar.
const DATE_TIME = new Intl.DateTimeFormat('ar-SA-u-nu-latn-ca-gregory', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Riyadh',
});

export function formatDateTime(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : DATE_TIME.format(date);
}
