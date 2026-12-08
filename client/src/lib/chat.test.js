import { describe, expect, it } from 'vitest';
import {
  HISTORY_LIMIT,
  detectLang,
  errorText,
  isStaffPath,
  serviceLinks,
  serviceSlugFromPath,
  suggestionList,
  trimHistory,
} from './chat.js';

describe('chat helpers', () => {
  it.each([
    ['كم السعر', 'ar'],
    ['how much', 'en'],
    ['How much is تجديد الإقامة', 'en'],
    ['123', 'ar'],
    ['', 'ar'],
  ])('detectLang(%s) = %s', (text, lang) => {
    expect(detectLang(text)).toBe(lang);
  });

  it('serviceLinks keeps only safe slugs with names, at most 3', () => {
    const links = serviceLinks([
      { slug: 'a', name: 'أ' },
      { slug: 'b-2', name: 'ب', extra: 'x' },
      { slug: '../x', name: 'x' },
      { slug: 'c', name: '  ' },
      { slug: 'd', name: 'د' },
      { slug: 'e', name: 'هـ' },
    ]);
    expect(links).toEqual([
      { slug: 'a', name: 'أ' },
      { slug: 'b-2', name: 'ب' },
      { slug: 'd', name: 'د' },
    ]);
    expect(serviceLinks('nope')).toEqual([]);
  });

  it('suggestionList keeps up to 3 short strings', () => {
    expect(suggestionList(['a', 2, '', 'b', 'c', 'd'])).toEqual(['a', 'b', 'c']);
    expect(suggestionList(['x'.repeat(501)])).toEqual([]);
    expect(suggestionList(null)).toEqual([]);
  });

  it.each([
    ['/s/abc', 'abc'],
    ['/s/abc/', 'abc'],
    ['/s/abc/book', 'abc'],
    ['/s/ABC', undefined],
    ['/c/abc', undefined],
    ['/s/abc/other', undefined],
  ])('serviceSlugFromPath(%s) = %s', (path, slug) => {
    expect(serviceSlugFromPath(path)).toBe(slug);
  });

  it.each([
    ['/staff', true],
    ['/staff/login', true],
    ['/admin/services', true],
    ['/', false],
    ['/staffing', false],
    ['/s/admin', false],
  ])('isStaffPath(%s) = %s', (path, expected) => {
    expect(isStaffPath(path)).toBe(expected);
  });

  it('errorText never uses the server message', () => {
    expect(errorText({ status: 429, message: 'x' }, 'ar')).toContain('أسئلة كثيرة');
    expect(errorText({ status: 500, message: 'x' }, 'en')).toContain('cannot answer');
    expect(errorText(null, 'ar')).toContain('تعذّر الرد');
  });

  it('trimHistory keeps the newest messages', () => {
    const list = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => i);
    expect(trimHistory(list)).toEqual(list.slice(5));
    expect(trimHistory([1, 2])).toEqual([1, 2]);
  });
});
