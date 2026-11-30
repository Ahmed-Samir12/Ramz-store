import { describe, expect, it } from 'vitest';
import { estimateTotal } from './pricing.js';

const perUnit = { pricingModel: 'PER_UNIT', priceHalalas: 150 };
const fixed = { pricingModel: 'FIXED', priceHalalas: 10000 };

describe('estimateTotal', () => {
  it('multiplies the unit price by the quantity for a per-unit service', () => {
    expect(estimateTotal(perUnit, { quantity: '3' })).toEqual({ quantity: 3, totalHalalas: 450 });
    expect(estimateTotal(perUnit, { quantity: ' 12 ' })).toEqual({
      quantity: 12,
      totalHalalas: 1800,
    });
  });

  it('uses the price as it is for a fixed-price service, ignoring any quantity', () => {
    expect(estimateTotal(fixed, {})).toEqual({ quantity: 1, totalHalalas: 10000 });
    expect(estimateTotal(fixed, { quantity: '5' })).toEqual({ quantity: 1, totalHalalas: 10000 });
  });

  it('gives no total while the quantity is empty, zero, negative, decimal or not a number', () => {
    for (const quantity of ['', '0', '-2', '1.5', 'abc', '١٢', undefined]) {
      expect(estimateTotal(perUnit, { quantity })).toBeNull();
    }
  });

  it('gives no total when it would not fit the price column or the service has no price', () => {
    expect(
      estimateTotal({ ...perUnit, priceHalalas: 99999999 }, { quantity: '999999999' }),
    ).toBeNull();
    expect(estimateTotal({ ...perUnit, priceHalalas: 1000000 }, { quantity: '3000' })).toBeNull();
    expect(estimateTotal({ pricingModel: 'FIXED', priceHalalas: null }, {})).toBeNull();
    expect(estimateTotal({ pricingModel: 'FIXED', priceHalalas: 0 }, {})).toBeNull();
  });
});
