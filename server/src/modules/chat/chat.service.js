// The chat assistant (ADR-043): a rule-based answerer over the public catalog. No language model, no outside call,
// nothing stored. It can only describe; it never books, pays, refunds or looks anything up about a person.
//
// answer({ message, serviceSlug }) -> { lang, text, services: [{ slug, name }], suggestions: [string] }
import { phrase, serviceAnswer, suggestions, topicAnswer } from './chat.answers.js';
import { getKnowledge } from './chat.knowledge.js';
import {
  INTENTS,
  MAX_SERVICES,
  MAX_TOPICS,
  STOP_WORDS,
  SYNONYMS,
  TOPIC_ORDER,
} from './chat.policy.js';
import {
  detectLanguage,
  hasAnyWord,
  looksPersonal,
  tokenize,
  variantsOf,
  wordsMatch,
} from './chat.text.js';

export function detectIntents(words) {
  return new Set(
    Object.keys(INTENTS).filter((intent) =>
      words.some((word) => variantsOf(word).some((form) => hasAnyWord([form], INTENTS[intent]))),
    ),
  );
}

// Scores every service against the question words. A word that names only one service is worth 1, a word shared by
// n services is worth 1/n to each, so a rare word ("تجاري") decides and a common one ("إصدار") only helps.
//   matched:    the best services when the best score is at least 1 (ties: up to MAX_SERVICES)
//   candidates: otherwise, the services that matched something, best first (for "did you mean")
export function matchServices(words, knowledge) {
  const scores = new Map();
  for (const word of words) {
    if (STOP_WORDS.has(word)) continue;
    const forms = variantsOf(SYNONYMS.get(word) ?? word);
    const hits = knowledge.services.filter((service) =>
      service.words.some((serviceWord) =>
        variantsOf(serviceWord).some((sw) => forms.some((form) => wordsMatch(form, sw))),
      ),
    );
    for (const service of hits) {
      scores.set(service, (scores.get(service) ?? 0) + 1 / hits.length);
    }
  }
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]); // stable: catalog order on ties
  const best = ranked[0]?.[1] ?? 0;
  if (best >= 1) {
    const matched = ranked.filter(([, score]) => Math.abs(score - best) < 1e-9).map(([s]) => s);
    return { matched: matched.slice(0, MAX_SERVICES), candidates: [] };
  }
  return { matched: [], candidates: ranked.slice(0, MAX_SERVICES).map(([s]) => s) };
}

// The general topics to answer, in TOPIC_ORDER, at most MAX_TOPICS. The contact answer already lists the branches
// with their hours, the branch list has the hours, and "when do you open" is about hours, not the 24-hour deadline.
// The booking answer stays even next to a service: it is the one that says "I cannot book for you".
function topicsFor(intents) {
  const topics = TOPIC_ORDER.filter((topic) => intents.has(topic)).filter((topic) => {
    if (topic === 'branches') return !intents.has('contact');
    if (topic === 'hours') return !intents.has('branches') && !intents.has('contact');
    if (topic === 'duration') return !intents.has('hours');
    return true;
  });
  return topics.slice(0, MAX_TOPICS);
}

const asLinks = (services) => services.map((s) => ({ slug: s.slug, name: s.name }));

export function compose({ message, serviceSlug }, knowledge) {
  const lang = detectLanguage(message);
  const words = tokenize(message);
  const intents = detectIntents(words);
  const { matched, candidates } = matchServices(words, knowledge);

  // ADR-067: the document lists belong to services, so a documents question needs a service, like a price question.
  const asksDocuments = intents.has('documents');
  const asksAboutAService = intents.has('price') || asksDocuments;
  const contextService = serviceSlug ? knowledge.bySlug.get(serviceSlug) : undefined;
  const services =
    matched.length > 0
      ? matched
      : asksAboutAService && candidates.length === 0 && contextService
        ? [contextService]
        : [];

  // Warnings come first. The message is never stored or logged, but people should not get used to typing these.
  const personalData = looksPersonal(message);
  const warnings = [];
  if (intents.has('credentials')) warnings.push(phrase(lang, 'credentials'));
  if (personalData) warnings.push(phrase(lang, 'personalData'));

  const parts = [];

  const summary = !asksAboutAService;
  for (const service of services) {
    parts.push(serviceAnswer(lang, service, { documents: asksDocuments, summary }));
  }

  let links = asLinks(services);
  if (services.length === 0 && candidates.length > 0) {
    parts.push([phrase(lang, 'candidates'), ...candidates.map((s) => `- ${s.name}`)].join('\n'));
    links = asLinks(candidates);
  } else if (services.length === 0 && asksAboutAService) {
    parts.push(phrase(lang, 'whichService'));
  }
  if (asksDocuments) parts.push(phrase(lang, 'documentsNote')); // once, whatever the number of services

  for (const topic of topicsFor(intents)) {
    parts.push(topicAnswer(lang, topic, knowledge));
  }

  let showSuggestions = false;
  if (parts.length === 0) {
    if (intents.has('greeting')) {
      parts.push(phrase(lang, 'greeting'));
      showSuggestions = true;
    } else if (intents.has('thanks')) {
      parts.push(phrase(lang, 'thanks'));
    } else if (warnings.length === 0) {
      parts.push(phrase(lang, 'notUnderstood'));
      showSuggestions = true;
    }
  }

  return {
    lang,
    text: [...warnings, ...parts].join('\n\n'),
    services: links,
    suggestions: showSuggestions ? suggestions(lang, knowledge) : [],
    // For the metadata log line only (T6.3); never sent to the browser.
    meta: {
      intents: [...intents].sort(),
      matched: services.length,
      candidates: services.length === 0 ? candidates.length : 0,
      contextUsed: services.length > 0 && matched.length === 0,
      personalData,
    },
  };
}

export async function answer(input) {
  const knowledge = await getKnowledge();
  return compose(input, knowledge);
}
