import { statusInfo } from './ticketStatus.js';

// How an employee sees a ticket's status. The status itself is decided by the server only (ADR-005); the customer
// wording in ticketStatus.js is the fallback for statuses an employee rarely meets.
const STAFF_STATUS = {
  ASSIGNED: { label: 'بانتظار البدء', tone: 'info' },
  IN_PROGRESS: { label: 'قيد التنفيذ', tone: 'info' },
  COMPLETED: { label: 'مكتمل', tone: 'ok' },
  TIMED_OUT: { label: 'انتهت المهلة', tone: 'warn' },
};

export function staffStatus(status) {
  const own = STAFF_STATUS[status];
  if (own) return own;
  const { label, tone } = statusInfo(status);
  return { label, tone };
}

// Only these two have a deadline that still matters to the employee.
export const isOpen = (status) => status === 'ASSIGNED' || status === 'IN_PROGRESS';

// One answer of the customer as text. A checkbox is yes or no; an unanswered field is a dash.
export function answerText(value) {
  if (value === true) return 'نعم';
  if (value === false) return 'لا';
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

// The WhatsApp link comes from the server, but a link is only followed when it points at WhatsApp.
export const safeWhatsAppUrl = (url) =>
  typeof url === 'string' && url.startsWith('https://wa.me/') ? url : null;
