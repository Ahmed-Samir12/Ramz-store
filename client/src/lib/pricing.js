// A PREVIEW of what the server will charge, shown while the customer fills the form. The server is the only place
// where the real total is calculated (shared/money.js); the browser never sends a price. This must follow the same
// rules so the preview matches the ticket: per-unit services multiply by a whole quantity of at least 1, and the
// total must fit the 32-bit price column.
export const MAX_TOTAL_HALALAS = 2_147_483_647;

// Returns { quantity, totalHalalas }, or null while the quantity is empty or not a whole number >= 1.
export function estimateTotal(service, details) {
  if (!Number.isSafeInteger(service.priceHalalas) || service.priceHalalas <= 0) return null;

  let quantity = 1;
  if (service.pricingModel === 'PER_UNIT') {
    const text = String(details.quantity ?? '').trim();
    if (!/^\d{1,9}$/.test(text)) return null;
    quantity = Number(text);
    if (quantity < 1) return null;
  }

  const totalHalalas = service.priceHalalas * quantity;
  if (!Number.isSafeInteger(totalHalalas) || totalHalalas > MAX_TOTAL_HALALAS) return null;
  return { quantity, totalHalalas };
}
