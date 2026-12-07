// Sample template_data for the email dev scripts (preview, send test). Fake data only: never a real customer.
// The name carries HTML on purpose, so a preview shows that escaping works.
export const SAMPLE_DATA = Object.freeze({
  customerName: 'سارة <b>تجربة</b>',
  publicCode: 'RZ-ABCD2345',
  serviceName: 'تصوير مستندات',
  branchName: 'فرع العليا',
  amountHalalas: 2500,
});

export const KINDS = ['BOOKING_CONFIRMED', 'TICKET_TIMED_OUT', 'TICKET_REFUNDED'];
