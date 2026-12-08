import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv.js';

describe('CSV export', () => {
  it('quotes every cell and doubles inner quotes', () => {
    expect(csvCell('سارة')).toBe('"سارة"');
    expect(csvCell('a "b" c')).toBe('"a ""b"" c"');
    expect(csvCell('a,b\nc')).toBe('"a,b\nc"');
    expect(csvCell(12)).toBe('"12"');
    expect(csvCell(null)).toBe('""');
  });

  it('neutralises text a spreadsheet would run as a formula', () => {
    for (const evil of ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\tx', '\rx']) {
      expect(csvCell(evil).startsWith(`"'`)).toBe(true);
    }
  });

  it('leaves negative NUMBERS alone (only typed text is a risk)', () => {
    expect(csvCell(-5)).toBe('"-5"');
  });

  it('starts with a byte order mark and uses CRLF line ends', () => {
    const text = toCsv(['الاسم', 'العدد'], [['سارة', 3]]);
    expect(text.startsWith('﻿')).toBe(true);
    expect(text.slice(1)).toBe('"الاسم","العدد"\r\n"سارة","3"');
  });
});
