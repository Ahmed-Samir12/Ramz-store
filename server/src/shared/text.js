// Untrusted text (a customer's name, an admin's service or branch name) made safe to place in a message: control
// characters become a space, bidi controls and the Arabic letter mark are removed, so a value cannot fake a new line
// or flip the reading direction of what follows. Used by the WhatsApp message (T5.1) and the emails (T5.4).
const CONTROL = /\p{Cc}/gu;
const BIDI = /[؜‎‏‪-‮⁦-⁩]/gu;

export function cleanText(text) {
  return String(text ?? '')
    .replace(BIDI, '')
    .replace(CONTROL, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}
