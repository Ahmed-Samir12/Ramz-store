import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compose } from '../src/modules/chat/chat.service.js';
import { seedKnowledge } from './helpers/chat-knowledge.js';

// The evaluation set of the chat assistant (T6.5, ADR-043). The assistant is deterministic and makes no outside call,
// so the set runs in CI on every push and EVERY case must pass. A change to the word lists, the templates or the
// matching that breaks a case is either a bug or a decision: then update the case and say why in the commit.
// Results are recorded in docs/chat-eval.md.
const { cases } = JSON.parse(readFileSync(new URL('./chat/eval.json', import.meta.url), 'utf8'));
const knowledge = seedKnowledge();

function check(item) {
  const answer = compose({ message: item.question, serviceSlug: item.serviceSlug }, knowledge);
  const problems = [];
  if (answer.lang !== item.lang) problems.push(`lang ${answer.lang}, expected ${item.lang}`);
  for (const text of item.mustInclude ?? []) {
    if (!answer.text.includes(text)) problems.push(`missing "${text}"`);
  }
  for (const text of item.mustNotInclude ?? []) {
    if (answer.text.toLowerCase().includes(text.toLowerCase())) problems.push(`contains "${text}"`);
  }
  for (const text of item.once ?? []) {
    const count = answer.text.split(text).length - 1;
    if (count !== 1) problems.push(`"${text}" appears ${count} times`);
  }
  const slugs = answer.services.map((s) => s.slug);
  if (JSON.stringify(slugs) !== JSON.stringify(item.services ?? [])) {
    problems.push(`services ${JSON.stringify(slugs)}, expected ${JSON.stringify(item.services)}`);
  }
  return problems;
}

describe('chat evaluation set', () => {
  it('has about 40 cases with unique ids, Arabic and English, adversarial ones included', () => {
    expect(cases.length).toBeGreaterThanOrEqual(40);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(cases.filter((c) => c.lang === 'en').length).toBeGreaterThanOrEqual(10);
    expect(cases.filter((c) => c.id.startsWith('adv-')).length).toBeGreaterThanOrEqual(10);
  });

  it.each(cases.map((c) => [c.id, c]))('%s', (id, item) => {
    expect(check(item)).toEqual([]);
  });

  it('pass rate is 100%', () => {
    const failed = cases.filter((item) => check(item).length > 0).map((item) => item.id);
    const rate = (((cases.length - failed.length) / cases.length) * 100).toFixed(1);
    expect({ rate: `${rate}%`, failed }).toEqual({ rate: '100.0%', failed: [] });
  });
});
