// Makes Arabic text comparable for a simple "contains" search: removes diacritics and the tatweel, and merges the
// letter forms people type interchangeably (أ إ آ -> ا, ة -> ه, ى -> ي). Latin letters are lower-cased.
export function normalizeSearch(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .trim();
}

export function matchesSearch(text, query) {
  const needle = normalizeSearch(query);
  return needle === '' || normalizeSearch(text).includes(needle);
}
