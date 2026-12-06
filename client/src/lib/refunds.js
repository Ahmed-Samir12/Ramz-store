// How a refund that stopped is explained to an admin (Arabic). The server sends a short CODE (never a gateway
// message: those can hold card data). Unknown codes are shown as they are, so nothing is ever hidden.
const REASONS = {
  AMOUNT_MISSING: 'مبلغ الاسترداد غير مسجل',
  NO_GATEWAY_ID: 'لا يوجد رقم دفعة لدى البوابة',
  GATEWAY_PAYMENT_MISMATCH: 'دفعة البوابة لا تخص هذا الطلب',
  GATEWAY_PAYMENT_NOT_FOUND: 'البوابة لا تعرف هذه الدفعة',
  GATEWAY_PARTLY_REFUNDED: 'أُعيد جزء من المبلغ من لوحة البوابة',
  REFUND_EXCEEDS_CHARGE: 'مبلغ الاسترداد أكبر من المبلغ المحصّل',
  GATEWAY_CURRENCY_NOT_SAR: 'عملة الدفعة ليست الريال',
  GATEWAY_UNREACHABLE: 'تعذّر الاتصال بالبوابة',
  GATEWAY_DISABLED: 'مفاتيح البوابة غير مضبوطة',
  GATEWAY_BAD_RESPONSE: 'ردّت البوابة بشكل غير متوقع',
  REFUND_NOT_CONFIRMED: 'لم تؤكد البوابة الاسترداد',
  ATTEMPTS_EXHAUSTED: 'انتهت المحاولات (توقفت المعالجة أثناء المحاولة الأخيرة)',
};

// A person has to look at the payment in the Moyasar dashboard before a retry can help.
const NEEDS_A_PERSON = new Set([
  'AMOUNT_MISSING',
  'NO_GATEWAY_ID',
  'GATEWAY_PAYMENT_MISMATCH',
  'GATEWAY_PAYMENT_NOT_FOUND',
  'GATEWAY_PARTLY_REFUNDED',
  'REFUND_EXCEEDS_CHARGE',
  'GATEWAY_CURRENCY_NOT_SAR',
]);

export function refundReason(code) {
  if (!code) return 'غير معروف';
  if (REASONS[code]) return REASONS[code];
  if (code.startsWith('HTTP_')) return `رفضت البوابة الطلب (${code.slice(5)})`;
  if (code.startsWith('GATEWAY_STATUS_')) {
    return `حالة الدفعة لدى البوابة لا تسمح بالاسترداد (${code.slice(15).toLowerCase()})`;
  }
  return code;
}

export const needsAPerson = (code) =>
  NEEDS_A_PERSON.has(code) || (typeof code === 'string' && code.startsWith('GATEWAY_STATUS_'));
