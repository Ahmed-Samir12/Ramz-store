import { describe, expect, it } from 'vitest';
import {
  detectLanguage,
  hasAnyWord,
  normalize,
  tokenize,
  wordsMatch,
} from '../src/modules/chat/chat.text.js';

describe('chat text: normalize', () => {
  it.each([
    ['الإقامة', 'الاقامه'],
    ['أسعار', 'اسعار'],
    ['آخر', 'اخر'],
    ['مستشفى', 'مستشفي'],
    ['مؤسسة', 'موسسه'],
    ['مسؤول', 'مسوول'],
    ['سَجِلٌّ', 'سجل'],
    ['تـــجديد', 'تجديد'],
    ['٠١٢٣٤٥٦٧٨٩', '0123456789'],
    ['۰۱۲۳۴۵۶۷۸۹', '0123456789'],
    ['PRICE?!', 'price'],
    ['كم السعر؟', 'كم السعر'],
    ['  a\u202E\u0007b  ', 'a b'],
  ])('%s -> %s', (input, output) => {
    expect(normalize(input)).toBe(output);
  });
});

describe('chat text: tokenize', () => {
  it('drops the Arabic article and its joined forms, keeps short roots whole', () => {
    expect(tokenize('والإقامة بالسجل للنسخة فالرخصة الا')).toEqual([
      'اقامه',
      'سجل',
      'نسخه',
      'رخصه',
      'الا',
    ]);
  });

  it('drops one-character words', () => {
    expect(tokenize('و a ب price')).toEqual(['price']);
  });

  it('returns nothing for empty or symbol-only text', () => {
    expect(tokenize('')).toEqual([]);
    expect(tokenize('?!.')).toEqual([]);
    expect(tokenize(null)).toEqual([]);
  });
});

describe('chat text: detectLanguage', () => {
  it.each([
    ['كم سعر الخدمة؟', 'ar'],
    ['how much is the iqama renewal?', 'en'],
    ['How much is تجديد الإقامة', 'en'],
    ['كم سعر iqama', 'ar'],
    ['12345', 'ar'],
    ['٠٥٠١٢٣٤٥٦٧', 'ar'],
    ['', 'ar'],
    ['?!', 'ar'],
  ])('%s -> %s', (text, lang) => {
    expect(detectLanguage(text)).toBe(lang);
  });
});

describe('chat text: wordsMatch', () => {
  it.each([
    ['اقامه', 'اقامه', true],
    ['اقامتي', 'اقامه', true],
    ['certificate', 'certificates', true],
    ['شهادات', 'شهاده', true],
    ['سجل', 'سجلات', false], // under 4 characters: exact only
    ['تجديد', 'تجاري', false],
    ['registration', 'renewal', false],
    ['price', 'prices', true],
    ['what', 'whatsapp', false], // more than 2 characters longer
    ['appointment', 'appointments', true],
  ])('%s ~ %s = %s', (a, b, expected) => {
    expect(wordsMatch(a, b)).toBe(expected);
    expect(wordsMatch(b, a)).toBe(expected);
  });

  it('hasAnyWord compares every word with every keyword', () => {
    expect(hasAnyWord(['كم', 'اسعار'], ['سعر', 'اسعار'])).toBe(true);
    expect(hasAnyWord(['كم'], ['سعر'])).toBe(false);
  });
});
