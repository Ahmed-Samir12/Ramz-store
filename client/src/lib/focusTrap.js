// Keeps Tab inside an open panel (the phone menu, the staff drawer): Tab after the last item goes to the first,
// Shift+Tab before the first goes to the last. Without it, focus walks into the page hidden behind the backdrop
// (found in the T8.8 keyboard pass). Call from a keydown handler; returns true when it moved focus.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function keepTabInside(event, container) {
  if (event.key !== 'Tab' || !container) return false;
  const items = [...container.querySelectorAll(FOCUSABLE)];
  if (items.length === 0) return false;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  const outside = !container.contains(active);
  if (event.shiftKey && (active === first || outside)) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && (active === last || outside)) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}
