// Text helpers of the chat assistant (ADR-043): normalising Arabic and English so a question can be compared with the
// catalog, splitting it into words, telling the language apart and comparing two words loosely. Pure functions.
import { cleanText } from '../../shared/text.js';

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu; // harakat, Quranic marks, tatweel
const LETTER_MAP = {
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ة: 'ه',
  ى: 'ي',
  ؤ: 'و',
  ئ: 'ي',
  ک: 'ك',
  ی: 'ي',
};
const ARABIC_INDIC = /[\u0660-\u0669]/gu; // Arabic-Indic digits
const PERSIAN = /[\u06F0-\u06F9]/gu; // Persian digits
const NOT_WORD = /[^\p{L}\p{N}]+/gu;

// Longest first: "وال" before "ال". A prefix is removed only if at least 3 letters remain ("الا" stays).
const ARABIC_PREFIXES = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال'];

export function normalize(text) {
  return cleanText(text)
    .replace(DIACRITICS, '')
    .replace(/[أإآٱةىؤئکی]/gu, (ch) => LETTER_MAP[ch])
    .replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(PERSIAN, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase()
    .replace(NOT_WORD, ' ')
    .trim();
}

function stripPrefix(word) {
  for (const prefix of ARABIC_PREFIXES) {
    if (word.startsWith(prefix) && word.length - prefix.length >= 3)
      return word.slice(prefix.length);
  }
  return word;
}

// The words of a text, normalised, without the Arabic article. Words shorter than 2 characters are dropped.
export function tokenize(text) {
  const normalized = normalize(text);
  if (!normalized) return [];
  return normalized
    .split(' ')
    .map(stripPrefix)
    .filter((word) => word.length >= 2);
}

// 'en' when the text has more English words than Arabic words, otherwise 'ar' (also for digits only or empty text).
// Words, not letters: "How much is تجديد الإقامة" is an English question about an Arabic service name, and Arabic
// words are often longer than the English ones around them.
export function detectLanguage(text) {
  let arabic = 0;
  let latin = 0;
  for (const word of String(text ?? '').split(/\s+/u)) {
    const arabicLetters = (word.match(/[\u0621-\u064A\u0671-\u06D3]/gu) ?? []).length;
    const latinLetters = (word.match(/[A-Za-z]/g) ?? []).length;
    if (arabicLetters > latinLetters) arabic += 1;
    else if (latinLetters > arabicLetters) latin += 1;
  }
  return latin > arabic ? 'en' : 'ar';
}

function commonPrefixLength(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  return i;
}

// Two normalised words "match" when they are equal, or both have 4+ characters, differ in length by at most 2, and
// share a prefix of at least 4 characters covering 75% of the shorter one: اقامتي ~ اقامه, certificate ~ certificates,
// but not what ~ whatsapp. No stemming library.
export function wordsMatch(a, b) {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 4 || Math.abs(a.length - b.length) > 2) return false;
  const common = commonPrefixLength(a, b);
  return common >= 4 && common >= 0.75 * shorter;
}

// True when the message seems to hold personal data the assistant never needs: an email address, or a run of 9 or
// more digits once spaces, dots and dashes between digits are removed (Saudi mobile 5XXXXXXXX / 05... / 9665...,
// national ID or iqama, card numbers, IBAN digits). Prices and quantities ("150", "5 copies") stay under 9 digits.
// Only used to show a warning: nothing is stored or sent anywhere.
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/u;

export function looksPersonal(text) {
  const digits = normalize(text).replace(/(\d)\s+(?=\d)/g, '$1');
  return EMAIL.test(String(text ?? '')) || /\d{9,}/.test(digits);
}

// The forms a word is compared in: itself, and without one joined letter و / ل / ب / ف (and, for, with, so) when 4+
// letters remain, so "وتجديد" (in "إصدار وتجديد الرخصة") and "لتجديد" also count as "تجديد". Both forms are kept
// because many words really start with these letters (وثائق, بطاقة): the extra form can only add a comparison.
const JOINED = ['و', 'ل', 'ب', 'ف'];

export function variantsOf(word) {
  return JOINED.includes(word[0]) && word.length >= 5 ? [word, word.slice(1)] : [word];
}

// True when one of the words matches one of the keywords (both already normalised).
export function hasAnyWord(words, keywords) {
  return words.some((word) => keywords.some((keyword) => wordsMatch(word, keyword)));
}
