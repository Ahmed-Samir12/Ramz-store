// What the chat assistant knows (ADR-043): a copy of the public catalog, prepared for matching and answering.
// buildKnowledge() is pure, so tests and the evaluation set can run it on the seed data without a database.
// getKnowledge() reads the database at most once per KNOWLEDGE_TTL_MS, and again at once after an admin change.
import { catalogVersion } from '../../shared/catalog-cache.js';
import { branchHoursText } from '../../shared/branch-hours.js';
import { cleanText } from '../../shared/text.js';
import { GENERIC_SLUG_WORDS, KNOWLEDGE_TTL_MS } from './chat.policy.js';
import * as repo from './chat.repository.js';
import { tokenize } from './chat.text.js';

// 2550 -> "25.50". Integer arithmetic on halalas, never a float (ADR-004).
export function riyalsText(halalas) {
  const whole = Math.floor(halalas / 100);
  const part = String(halalas % 100).padStart(2, '0');
  return `${whole}.${part}`;
}

const UNIT_AR = { PER_UNIT: 'للوحدة', MONTHLY: 'شهريًا' };
const UNIT_EN = { PER_UNIT: ' per unit', MONTHLY: ' per month' };

// The price of a service in both languages, or null when it has no usable price (the booking refuses it too).
// The Arabic text uses the admin's unit label ("للنسخة") when there is one; English has only the generic unit.
export function formatPrices({ pricingModel, priceHalalas, priceUnitLabel }) {
  if (!Number.isSafeInteger(priceHalalas) || priceHalalas <= 0) return null;
  const amount = riyalsText(priceHalalas);
  const unitAr = cleanText(priceUnitLabel) || UNIT_AR[pricingModel] || '';
  return {
    ar: `${amount} ريال${unitAr ? ` ${unitAr}` : ''}`,
    en: `SAR ${amount}${UNIT_EN[pricingModel] ?? ''}`,
  };
}

// The words a question can use to name a service: its Arabic name and the words of its slug
// ("business-commercial-registration" -> commercial, registration), without the category words of the slug.
function serviceWords(service) {
  const fromSlug = service.slug.split('-').filter((word) => !GENERIC_SLUG_WORDS.includes(word));
  return [...new Set([...tokenize(service.nameAr), ...tokenize(fromSlug.join(' '))])];
}

// rows: { categories: [{ slug, nameAr, serviceGroups: [{ slug, nameAr, services: [...] }] }], branches: [...] }
// Every text that came from an admin is cleaned (no control or bidi characters) before it can reach an answer.
export function buildKnowledge(rows) {
  const services = [];
  for (const category of rows.categories) {
    for (const group of category.serviceGroups) {
      for (const service of group.services) {
        services.push({
          slug: service.slug,
          name: cleanText(service.nameAr),
          description: cleanText(service.descriptionAr),
          documents: (service.requiredDocsAr ?? []).map(cleanText).filter(Boolean),
          price: formatPrices(service),
          categoryName: cleanText(category.nameAr),
          words: serviceWords(service),
        });
      }
    }
  }
  const branches = rows.branches.map((branch) => ({
    name: cleanText(branch.nameAr),
    address: cleanText(branch.addressAr),
    // ADR-061: 12-hour times in both languages, no timezone label (Riyadh time is implied).
    hours: { ar: branchHoursText(branch, 'ar'), en: branchHoursText(branch, 'en') },
  }));
  // Categories that still show at least one service (the same rule as the public home page).
  const categories = rows.categories
    .filter((category) => category.serviceGroups.some((group) => group.services.length > 0))
    .map((category) => cleanText(category.nameAr));
  return { services, branches, categories, bySlug: new Map(services.map((s) => [s.slug, s])) };
}

// ---- cache -------------------------------------------------------------------------------------------------------

let cached = null; // { knowledge, version, at }
let building = null; // { version, promise }: concurrent misses share one database read

export async function getKnowledge(now = Date.now) {
  const version = catalogVersion();
  if (cached && cached.version === version && now() - cached.at < KNOWLEDGE_TTL_MS) {
    return cached.knowledge;
  }
  if (building && building.version === version) return building.promise;

  const promise = (async () => {
    const knowledge = buildKnowledge(await repo.loadCatalog());
    // Cached only if no admin change committed while we were reading: otherwise this copy may already be old. The
    // request that started the read still gets it (it is what the database said when it asked).
    if (catalogVersion() === version) cached = { knowledge, version, at: now() };
    return knowledge;
  })();
  building = { version, promise };
  try {
    return await promise;
  } finally {
    if (building?.promise === promise) building = null;
  }
}

// Tests only: forget the cached copy.
export function clearKnowledgeCache() {
  cached = null;
  building = null;
}
