// The "notify the customer on WhatsApp" link (ADR-012, T5.1). The system never sends the message: the employee opens
// this link, WhatsApp opens a chat with the prepared text, and the employee sends it from their own phone.
// Pure: no database, no network.

// A stored phone is already normalized by the booking (shared/phone.js): 966 and a Saudi mobile that starts with 5.
const STORED_MOBILE = /^9665\d{8}$/;

// Longer is cut: the name and the service are customer or admin text, and the whole message must stay short.
const MAX_MESSAGE_LENGTH = 500;
const clip = (text, max) => {
  const value = String(text ?? '').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

// Arabic, addressed to the customer. Contains the name, service, ticket code and branch. NEVER the phone number and
// never the price.
export function completedMessage({ customerName, serviceName, publicCode, branchName }) {
  const text =
    `مرحباً ${clip(customerName, 80)}، خدمتك (${clip(serviceName, 120)}) ` +
    `برقم الطلب ${clip(publicCode, 20)} جاهزة للاستلام في ${clip(branchName, 80)}. ` +
    'شكراً لاختيارك مكتبة الرمز الرقمية.';
  return text.slice(0, MAX_MESSAGE_LENGTH);
}

// https://wa.me/<number>?text=<encoded message>, or null when the stored phone is not a Saudi mobile (the page then
// shows no button instead of a broken link). The number is checked against a fixed pattern, so nothing the customer
// typed can change the host or the path of the link.
export function buildWhatsAppLink({ phone, message }) {
  if (typeof phone !== 'string' || !STORED_MOBILE.test(phone)) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(String(message).slice(0, MAX_MESSAGE_LENGTH))}`;
}
