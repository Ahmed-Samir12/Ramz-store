import { describe, expect, it } from 'vitest';
import { formatPrice, formatSar, halalasToRiyals } from './format.js';

describe('money formatting', () => {
  it('formats halalas as riyals with two decimals', () => {
    expect(formatSar(12500)).toContain('125.00');
    expect(formatSar(150)).toContain('1.50');
    expect(formatSar(5)).toContain('0.05');
  });

  it('adds the unit label when there is one', () => {
    const text = formatPrice({ priceHalalas: 150, priceUnitLabel: 'للنسخة' });
    expect(text).toContain('1.50');
    expect(text).toContain('/ للنسخة');
    expect(formatPrice({ priceHalalas: 150, priceUnitLabel: null })).not.toContain('/');
  });

  it('converts halalas to the riyal text of the admin field without floats', () => {
    expect(halalasToRiyals(2550)).toBe('25.50');
    expect(halalasToRiyals(5)).toBe('0.05');
    expect(halalasToRiyals(10000)).toBe('100.00');
  });
});
