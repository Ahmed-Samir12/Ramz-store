// Pure helpers of the chat widget (T6.4, ADR-043). The server decides every answer; the browser only shows it.

export const MESSAGE_MAX_CHARS = 500; // same as the server (chat.policy.js)
export const HISTORY_LIMIT = 40; // messages kept on screen; older ones are dropped (nothing is stored anywhere)
const MAX_LINKS = 3;
const SLUG = /^[a-z0-9-]{1,60}$/;

// Same rule as the server: more English words than Arabic words means English. Used only for the widget's own texts
// (the fallback) and for nothing the server decides.
export function detectLang(text) {
  let arabic = 0;
  let latin = 0;
  for (const word of String(text ?? '').split(/\s+/u)) {
    const a = (word.match(/[\u0621-\u064A\u0671-\u06D3]/gu) ?? []).length;
    const l = (word.match(/[A-Za-z]/g) ?? []).length;
    if (a > l) arabic += 1;
    else if (l > a) latin += 1;
  }
  return latin > arabic ? 'en' : 'ar';
}

// The service buttons of an answer: only well-formed slugs and text names, at most 3. A link can only point to a
// service page of this site (/s/<slug>), whatever the server sent.
export function serviceLinks(services) {
  if (!Array.isArray(services)) return [];
  return services
    .filter(
      (s) =>
        s &&
        typeof s.slug === 'string' &&
        SLUG.test(s.slug) &&
        typeof s.name === 'string' &&
        s.name.trim() !== '',
    )
    .slice(0, MAX_LINKS)
    .map((s) => ({ slug: s.slug, name: s.name }));
}

export function suggestionList(suggestions) {
  if (!Array.isArray(suggestions)) return [];
  return suggestions
    .filter((s) => typeof s === 'string' && s.trim() !== '' && s.length <= MESSAGE_MAX_CHARS)
    .slice(0, 3);
}

// The service page the visitor is on, sent as context so "how much?" means this service.
export function serviceSlugFromPath(pathname) {
  const match = /^\/s\/([a-z0-9-]{1,60})(?:\/book)?\/?$/.exec(pathname ?? '');
  return match ? match[1] : undefined;
}

// The widget is for customers: not on staff or admin pages.
export function isStaffPath(pathname) {
  return /^\/(staff|admin)(\/|$)/.test(pathname ?? '');
}

const TEXTS = {
  ar: {
    fallback: 'عذرًا، تعذّر الرد الآن. يمكنك تصفّح الخدمات من الصفحة الرئيسية أو زيارة أحد فروعنا.',
    tooMany: 'أرسلت أسئلة كثيرة في وقت قصير. حاول مرة أخرى بعد قليل.',
  },
  en: {
    fallback:
      'Sorry, I cannot answer right now. You can browse the services from the home page or visit one of our branches.',
    tooMany: 'You sent many questions in a short time. Please try again in a moment.',
  },
};

// What to show when the request fails: never the server's error, only one of these fixed texts.
export function errorText(error, lang) {
  return error?.status === 429 ? TEXTS[lang].tooMany : TEXTS[lang].fallback;
}

export function trimHistory(messages) {
  return messages.length > HISTORY_LIMIT ? messages.slice(-HISTORY_LIMIT) : messages;
}
