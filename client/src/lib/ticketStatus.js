// How a ticket status is shown to the customer (Arabic). One entry per TicketStatus of the server; the test
// src/lib/ticketStatus.test.js fails if one is missing. The statuses are decided by the server only (ADR-005).
// `tone` picks the colour of the badge: ok, warn, info or muted.

const REFUND_NOTE = 'قد يستغرق وصول المبلغ إلى حسابك البنكي عدة أيام.';

export const TICKET_STATUS = {
  UNPAID: {
    label: 'بانتظار الدفع',
    tone: 'warn',
    note: 'لم يكتمل الدفع بعد. يُلغى الطلب تلقائياً إذا لم يُدفع قبل الموعد الموضح أدناه.',
  },
  PAID_UNASSIGNED: {
    label: 'تم الدفع، بانتظار الإسناد',
    tone: 'info',
    note: 'استلمنا الدفع، وسيُسند طلبك إلى أحد موظفي الفرع قريباً.',
  },
  ASSIGNED: {
    label: 'تم إسناد الطلب',
    tone: 'info',
    note: 'أُسند طلبك إلى أحد موظفي الفرع وسيبدأ العمل عليه قريباً.',
  },
  IN_PROGRESS: {
    label: 'قيد التنفيذ',
    tone: 'info',
    note: 'يعمل فريق الفرع على طلبك الآن.',
  },
  COMPLETED: {
    label: 'مكتمل',
    tone: 'ok',
    note: 'طلبك جاهز. يمكنك استلامه من الفرع الذي اخترته.',
  },
  TIMED_OUT: {
    label: 'تأخر التنفيذ',
    tone: 'warn',
    note: `لم يكتمل طلبك خلال المدة المحددة، وسيُعاد المبلغ إليك تلقائياً. ${REFUND_NOTE}`,
  },
  REFUND_PENDING: {
    label: 'جارٍ استرداد المبلغ',
    tone: 'warn',
    note: `نعمل على إعادة المبلغ إليك. ${REFUND_NOTE}`,
  },
  REFUNDED: {
    label: 'تم استرداد المبلغ',
    tone: 'ok',
    note: `أُعيد المبلغ إليك. ${REFUND_NOTE}`,
  },
  REFUND_FAILED: {
    label: 'تعذر الاسترداد التلقائي',
    tone: 'warn',
    note: 'تعذر إعادة المبلغ تلقائياً. يتابع الفريق هذه الحالة، وللاستفسار تواصل مع الفرع الذي اخترته.',
  },
  CANCELLED: {
    label: 'ملغي',
    tone: 'muted',
    note: 'تم إلغاء هذا الطلب. يمكنك إنشاء طلب جديد من الصفحة الرئيسية.',
  },
};

// A status this version of the page does not know (the server got a new one) still shows something sensible.
const UNKNOWN = { label: 'قيد المعالجة', tone: 'info', note: '' };

export const statusInfo = (status) => TICKET_STATUS[status] ?? UNKNOWN;

// The deadline is only meaningful while the work is still open.
const OPEN = new Set(['PAID_UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS']);

// The important times of a ticket, in the order they happen. A time the server did not send is left out.
export function ticketTimes(ticket) {
  return [
    { label: 'تاريخ الطلب', value: ticket.createdAt },
    { label: 'يُلغى تلقائياً إن لم يُدفع قبل', value: ticket.expiresAt },
    { label: 'تاريخ الدفع', value: ticket.paidAt },
    { label: 'الموعد النهائي للتنفيذ', value: OPEN.has(ticket.status) ? ticket.dueAt : null },
    { label: 'تاريخ الاكتمال', value: ticket.completedAt },
    { label: 'تاريخ انتهاء المهلة', value: ticket.timedOutAt },
  ].filter((time) => time.value);
}
