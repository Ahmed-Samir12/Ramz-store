// Customer service requests (ADR-066): Arabic labels and small helpers shared by the admin pages.

export const REQUEST_STATUS = {
  PENDING: 'جديد',
  IN_REVIEW: 'قيد المراجعة',
  SERVICE_CREATED: 'أُنشئت الخدمة',
  REJECTED: 'مرفوض',
};

// A request can become a service, or be rejected, only while it is open (the server decides; this hides buttons).
export const isOpenRequest = (status) => status === 'PENDING' || status === 'IN_REVIEW';

// A service slug proposal from the requested name: the admin must still type or confirm a real slug (Arabic names
// give nothing usable, so the proposal is often empty). Lower-case latin words joined by single hyphens.
export function slugSuggestion(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}
