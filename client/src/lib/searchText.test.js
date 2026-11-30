import { describe, expect, it } from 'vitest';
import { matchesSearch, normalizeSearch } from './searchText.js';

describe('normalizeSearch', () => {
  it('merges the letter forms people type interchangeably', () => {
    expect(normalizeSearch('أحمد')).toBe(normalizeSearch('احمد'));
    expect(normalizeSearch('شهادة')).toBe(normalizeSearch('شهاده'));
    expect(normalizeSearch('مستشفى')).toBe(normalizeSearch('مستشفي'));
  });

  it('removes diacritics and tatweel, and lower-cases Latin letters', () => {
    expect(normalizeSearch('كَتَابَـة')).toBe(normalizeSearch('كتابه'));
    expect(normalizeSearch('  PDF ')).toBe('pdf');
  });

  it('copes with missing input', () => {
    expect(normalizeSearch(undefined)).toBe('');
    expect(normalizeSearch(null)).toBe('');
  });
});

describe('matchesSearch', () => {
  it('matches everything for an empty query', () => {
    expect(matchesSearch('طباعة بحث', '')).toBe(true);
    expect(matchesSearch('طباعة بحث', '   ')).toBe(true);
  });

  it('matches a part of the text, ignoring letter forms', () => {
    expect(matchesSearch('استخراج شهادة دراسية', 'شهاده')).toBe(true);
    expect(matchesSearch('استخراج شهادة دراسية', 'إستخراج')).toBe(true);
    expect(matchesSearch('استخراج شهادة دراسية', 'طباعة')).toBe(false);
  });
});
