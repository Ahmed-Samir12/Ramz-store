import { describe, expect, it } from 'vitest';
import { countdownTone, formatRemaining } from './countdown.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

describe('formatRemaining', () => {
  it('shows hours, minutes and seconds with Latin digits', () => {
    expect(formatRemaining(3 * HOUR + 7 * MIN + 5000)).toBe('03:07:05');
    expect(formatRemaining(23 * HOUR + 59 * MIN + 59_000)).toBe('23:59:59');
  });

  it('never shows a negative time', () => {
    expect(formatRemaining(0)).toBe('00:00:00');
    expect(formatRemaining(-5000)).toBe('00:00:00');
  });

  it('drops the fraction of a second', () => {
    expect(formatRemaining(1999)).toBe('00:00:01');
  });
});

describe('countdownTone', () => {
  it('turns urgent as the deadline gets close', () => {
    expect(countdownTone(10 * HOUR)).toBe('ok');
    expect(countdownTone(3 * HOUR - 1)).toBe('warn');
    expect(countdownTone(HOUR - 1)).toBe('danger');
  });

  it('is expired at and after the deadline', () => {
    expect(countdownTone(0)).toBe('expired');
    expect(countdownTone(-1)).toBe('expired');
  });

  it('does not alarm on a value it cannot read', () => {
    expect(countdownTone(Number.NaN)).toBe('ok');
  });
});
