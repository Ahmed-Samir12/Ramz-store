// CSV export, built in the browser from data the page already has (no new endpoint, ADR-047).
//
// Safety: a cell that starts with = + - @, a tab or a carriage return is prefixed with an apostrophe, so a spreadsheet
// shows it as text instead of running it as a formula (CSV/formula injection: an employee's name is typed by people).
// Every cell is quoted and inner quotes doubled (RFC 4180). The file starts with a UTF-8 byte order mark so Excel
// opens the Arabic text correctly; lines end with CRLF.
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value) {
  if (value === null || value === undefined) return '""';
  let text = String(value);
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

// headers: ['الاسم', ...]; rows: [[...], ...] in the same order.
export function toCsv(headers, rows) {
  return '﻿' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

// Starts a download of `text` as `filename`. The object URL is released right after the click.
export function downloadCsv(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
