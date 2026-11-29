import { describe, expect, it } from 'vitest';
import { normalizeSaudiMobile } from '../src/shared/phone.js';

describe('normalizeSaudiMobile', () => {
  it.each([
    ['0501234567', '966501234567'],
    ['501234567', '966501234567'],
    ['+966501234567', '966501234567'],
    ['00966501234567', '966501234567'],
    ['٠٥٠١٢٣٤٥٦٧', '966501234567'],
    ['۰۵۰۱۲۳۴۵۶۷', '966501234567'],
    ['+٩٦٦ ٥٠ ١٢٣ ٤٥٦٧', '966501234567'],
    ['966-50-123-4567', '966501234567'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeSaudiMobile(input)).toBe(expected);
  });

  it.each([
    '',
    '1234567890',
    '055123456',
    '9665012345678',
    '+966-11-123-4567',
    '0501234567abc',
    null,
    undefined,
    501234567,
  ])('rejects invalid input %j', (input) => {
    expect(normalizeSaudiMobile(input)).toBeNull();
  });
});
