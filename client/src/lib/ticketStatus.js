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

// The times that are still ahead of the customer. The times that already happened are shown in the timeline.
export function ticketDeadlines(ticket) {
  return [
    { label: 'يُلغى تلقائياً إن لم يُدفع قبل', value: ticket.expiresAt },
    { label: 'الموعد النهائي للتنفيذ', value: OPEN.has(ticket.status) ? ticket.dueAt : null },
  ].filter((deadline) => deadline.value);
}

// The progress of a ticket as steps. Each step has a state:
//   done (finished), current (happening or next), upcoming, problem (needs attention), stopped (ended early).
// Only what the server sends is shown: there is no assignment or start time in the tracking answer, so those
// steps have a state but no time. Step names are nouns, so they never repeat a status label.
const STEP_LABEL = {
  received: 'استلام الطلب',
  payment: 'الدفع',
  assignment: 'إسناد الطلب',
  work: 'تنفيذ الطلب',
  done: 'اكتمال الطلب',
  timeout: 'انتهاء المهلة',
  refund: 'استرداد المبلغ',
  cancelled: 'إلغاء الطلب',
};

const step = (key, state, time = null) => ({ key, label: STEP_LABEL[key], state, time });

// The normal path, and how many of its steps are finished for each status.
const MAIN_PATH = ['received', 'payment', 'assignment', 'work', 'done'];
const FINISHED = { UNPAID: 1, PAID_UNASSIGNED: 2, ASSIGNED: 3, IN_PROGRESS: 3, COMPLETED: 5 };

export function ticketTimeline(ticket) {
  const times = { received: ticket.createdAt, payment: ticket.paidAt, done: ticket.completedAt };
  const finished = FINISHED[ticket.status];

  if (finished !== undefined) {
    return MAIN_PATH.map((key, index) => {
      if (index >= finished) return step(key, index === finished ? 'current' : 'upcoming');
      return step(key, 'done', times[key] ?? null);
    });
  }

  // The ticket left the normal path (timeout, refund, cancellation). A step is shown only when the ticket
  // really went through it.
  const steps = [step('received', 'done', ticket.createdAt)];
  if (ticket.paidAt) steps.push(step('payment', 'done', ticket.paidAt));

  const timedOut = ticket.timedOutAt ? [step('timeout', 'done', ticket.timedOutAt)] : [];

  switch (ticket.status) {
    case 'TIMED_OUT':
      steps.push(step('timeout', 'problem', ticket.timedOutAt), step('refund', 'upcoming'));
      break;
    case 'REFUND_PENDING':
      steps.push(...timedOut, step('refund', 'current'));
      break;
    case 'REFUNDED':
      steps.push(...timedOut, step('refund', 'done'));
      break;
    case 'REFUND_FAILED':
      steps.push(...timedOut, step('refund', 'problem'));
      break;
    case 'CANCELLED':
      steps.push(step('cancelled', 'stopped'));
      break;
    default:
      break; // a status this version does not know: only what is certain is shown
  }
  return steps;
}
