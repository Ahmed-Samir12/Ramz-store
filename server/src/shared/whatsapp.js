// The "notify the customer on WhatsApp" link (ADR-012, T5.1). The system never sends the message: the employee opens
// this link, WhatsApp opens a chat with the prepared text, and the employee sends it from their own phone.
// Pure: no database, no network.
import { normalizeSaudiMobile } from './phone.js';

// Longer input is refused before any work: a phone number in any accepted spelling fits easily
// ("+966 50 123 4567", "00966-50-123-4567", Arabic-Indic digits).
const MAX_PHONE_INPUT = 32;

// Longer is cut: the name and the service are customer or admin text, and the whole message must stay short.
const MAX_MESSAGE_LENGTH = 500;

// Control characters (line breaks, NUL, ...) become a space; bidi controls and the Arabic letter mark are removed, so a
// name or a branch cannot break the message into fake lines or flip the reading direction of the parts after it.
const CONTROL = /\p{Cc}/gu;
const BIDI = /[؜‎‏‪-‮⁦-⁩]/gu;

export function cleanText(text) {
  return String(text ?? '')
    .replace(BIDI, '')
    .replace(CONTROL, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

const clip = (text, max) => {
  const value = cleanText(text);
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

// Arabic, addressed to the customer. Contains the name, service, ticket code and branch (decision 2026-12-07, plan
// section 8). NEVER the phone number, the price, ID numbers or form answers.
export function completedMessage({ customerName, serviceName, publicCode, branchName }) {
  const text =
    `مرحباً ${clip(customerName, 80)}، خدمتك (${clip(serviceName, 120)}) ` +
    `برقم الطلب ${clip(publicCode, 20)} جاهزة للاستلام في ${clip(branchName, 80)}. ` +
    'شكراً لاختيارك مكتبة الرمز الرقمية.';
  return text.slice(0, MAX_MESSAGE_LENGTH);
}

// The phone in the form wa.me wants (international digits, no "+"), or null when it is not a Saudi mobile. Accepts
// every spelling shared/phone.js accepts: 05xxxxxxxx, 5xxxxxxxx, 9665..., +9665..., 009665..., spaces, dashes and
// Arabic-Indic digits.
export function whatsAppNumber(phone) {
  if (typeof phone !== 'string' || phone.length > MAX_PHONE_INPUT) return null;
  return normalizeSaudiMobile(phone);
}

// https://wa.me/<number>?text=<encoded message>, or null when the phone is not a Saudi mobile (the page then shows no
// button instead of a broken link). The number is rebuilt from digits only, so nothing the customer typed can change
// the host or the path of the link; the text is percent-encoded, so it cannot add parameters or a fragment.
export function buildWhatsAppLink({ phone, message }) {
  const number = whatsAppNumber(phone);
  if (!number) return null;
  const text = String(message ?? '').slice(0, MAX_MESSAGE_LENGTH);
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
