// Sample template_data for the email dev scripts (preview, send test). Fake data only: never a real customer.
// The name carries HTML on purpose, so a preview shows that escaping works.
export const SAMPLE_DATA = Object.freeze({
  customerName: 'سارة <b>تجربة</b>',
  publicCode: 'RZ-ABCD2345',
  serviceName: 'تصوير مستندات',
  branchName: 'فرع العليا',
  amountHalalas: 2500,
});

// ADR-047: the two staff emails take their own data (a fake token: it confirms nothing).
const STAFF_SAMPLES = Object.freeze({
  STAFF_EMAIL_CONFIRM: { fullName: 'سارة <b>تجربة</b>', token: 'A'.repeat(43) },
  STAFF_EMAIL_CHANGE_NOTICE: { fullName: 'سارة <b>تجربة</b>', maskedEmail: 's***@example.test' },
});

export const KINDS = [
  'BOOKING_CONFIRMED',
  'TICKET_TIMED_OUT',
  'TICKET_REFUNDED',
  'STAFF_EMAIL_CONFIRM',
  'STAFF_EMAIL_CHANGE_NOTICE',
];

export const sampleData = (kind) => STAFF_SAMPLES[kind] ?? SAMPLE_DATA;
