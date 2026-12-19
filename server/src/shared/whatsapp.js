// The "notify the customer on WhatsApp" link (ADR-012, T5.1). The system never sends the message: the employee opens
// this link, WhatsApp opens a chat with the prepared text, and the employee sends it from their own phone.
// Pure: no database, no network.
import { normalizeSaudiMobile } from './phone.js';
import { cleanText } from './text.js';

export { cleanText }; // kept for callers and tests of T5.1

// Longer input is refused before any work: a phone number in any accepted spelling fits easily
// ("+966 50 123 4567", "00966-50-123-4567", Arabic-Indic digits).
const MAX_PHONE_INPUT = 32;

// Longer is cut: the name and the service are customer or admin text, and the whole message must stay short.
const MAX_MESSAGE_LENGTH = 500;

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
    'شكراً لاختيارك شركة الرمز الرقمية للخدمات العامة والتعقيب.';
  return text.slice(0, MAX_MESSAGE_LENGTH);
}

// ADR-066: a customer asked for a service that was not in the catalog; an admin published it. Arabic, addressed to
// the customer: their name, the new service's name, its price and the link to its public page. NEVER the phone number
// or the request description. Every value is cleaned (no control or bidi characters) and clipped; the URL is built by
// serviceUrl() below from the configured BASE_URL and a validated slug, never from customer text.
export function serviceAddedMessage({
  customerName,
  serviceName,
  priceText: price,
  serviceUrl: url,
}) {
  const text =
    `مرحباً ${clip(customerName, 60)}، تم إضافة الخدمة التي طلبتها: ${clip(serviceName, 100)}، ` +
    `وأصبحت متاحة الآن بسعر ${clip(price, 40)}. ` +
    `يمكنك الاطلاع عليها والحجز من خلال الرابط التالي: ${cleanText(url)} . ` +
    'شكراً لاختيارك شركة الرمز الرقمية.';
  return text.slice(0, MAX_MESSAGE_LENGTH);
}

// The public page of a service: <baseUrl>/s/<slug>. The slug must be a catalog slug (lower-case letters, digits and
// single hyphens); anything else answers null, so a bad value can never change the path or add a query or fragment.
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function serviceUrl(baseUrl, slug) {
  if (typeof slug !== 'string' || slug.length > 60 || !SLUG.test(slug)) return null;
  return new URL(`/s/${slug}`, baseUrl).toString();
}

// A service price for a message: "150.00 ريال" or "150.00 ريال للعقد". Integer halalas in, text out (no floats).
export function priceText({ priceHalalas, priceUnitLabel }) {
  if (!Number.isSafeInteger(priceHalalas) || priceHalalas <= 0) return '';
  const riyals = `${Math.floor(priceHalalas / 100)}.${String(priceHalalas % 100).padStart(2, '0')}`;
  const unit = cleanText(priceUnitLabel);
  return unit ? `${riyals} ريال ${unit}` : `${riyals} ريال`;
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
