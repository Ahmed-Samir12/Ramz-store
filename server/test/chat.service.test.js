import { describe, expect, it } from 'vitest';
import { compose, detectIntents, matchServices } from '../src/modules/chat/chat.service.js';
import { tokenize } from '../src/modules/chat/chat.text.js';
import { seedKnowledge } from './helpers/chat-knowledge.js';

// The rule-based assistant on the seed catalog (prisma/seed-data.js): 7 services, 3 branches. ADR-043.
const knowledge = seedKnowledge();
const ask = (message, serviceSlug) => compose({ message, serviceSlug }, knowledge);
const slugs = (answer) => answer.services.map((s) => s.slug);

describe('chat: intents', () => {
  it.each([
    ['كم سعر الخدمة', ['price']],
    ['بكم تجديد الإقامة؟', ['price']],
    ['ايش المستندات المطلوبة', ['documents']],
    ['how much does it cost', ['price']],
    ['what documents should I bring', ['documents']],
    ['وين فروعكم', ['branches']],
    ['متى تفتحون', ['duration', 'hours']],
    ['where is your branch', ['branches']],
    ['كيف أتتبع طلبي', ['track']],
    ['متى يرجع فلوسي', ['duration', 'refund']],
    ['refund policy', ['refund']],
    ['هل الدفع بمدى', ['payment']],
    ['كيف احجز', ['booking']],
    ['اعطني كلمة المرور', ['credentials']],
    ['send me the OTP', ['credentials']],
    ['ابي اكلم موظف', ['contact']],
    ['السلام عليكم', ['greeting']],
    ['شكرا لك', ['thanks']],
    ['what services do you offer', ['services']],
  ])('%s -> %j', (message, intents) => {
    expect([...detectIntents(tokenize(message))].sort()).toEqual(intents);
  });

  it('"what" is not "whatsapp" (no contact intent)', () => {
    expect(detectIntents(tokenize('what is the price')).has('contact')).toBe(false);
  });
});

describe('chat: service matching', () => {
  it.each([
    ['تجديد الإقامة', 'individual-residency-renewal'],
    ['تجديد اقامتي', 'individual-residency-renewal'],
    ['iqama renewal', 'individual-residency-renewal'],
    ['السجل التجاري', 'business-commercial-registration'],
    ['commercial registration', 'business-commercial-registration'],
    ['الرخصة البلدية', 'business-municipal-license'],
    ['municipal license', 'business-municipal-license'],
    ['اختبار القدرات', 'student-qiyas-registration'],
    ['قياس', 'student-qiyas-registration'],
    ['qiyas', 'student-qiyas-registration'],
    ['طباعة الشهادات', 'student-academic-certificates'],
    ['حجز موعد', 'individual-government-appointments'],
    ['الباقة الشهرية', 'business-monthly-follow-up'],
    ['الإِقَامَة', 'individual-residency-renewal'], // with diacritics
  ])('%s -> %s', (message, slug) => {
    const { matched } = matchServices(tokenize(message), knowledge);
    expect(matched.map((s) => s.slug)).toEqual([slug]);
  });

  it('a word shared by two services offers both as candidates instead of guessing', () => {
    const { matched, candidates } = matchServices(tokenize('تجديد'), knowledge);
    expect(matched).toEqual([]);
    expect(candidates.map((s) => s.slug)).toEqual([
      'individual-residency-renewal',
      'business-municipal-license',
    ]);
  });

  it.each(['كم السعر', 'hello', 'جواز السفر', 'ما هي الخدمة'])('%s names no service', (message) => {
    expect(matchServices(tokenize(message), knowledge)).toEqual({ matched: [], candidates: [] });
  });
});

describe('chat: answers', () => {
  it('Arabic question -> Arabic answer with the price from the database and the service link', () => {
    const answer = ask('كم سعر تجديد الإقامة؟');
    expect(answer.lang).toBe('ar');
    expect(answer.text).toContain('80.00 ريال');
    expect(answer.text).toContain('إجراءات تجديد الإقامة');
    expect(answer.services).toEqual([
      { slug: 'individual-residency-renewal', name: 'إجراءات تجديد الإقامة' },
    ]);
  });

  it('English question -> English answer (Arabic catalog names inside)', () => {
    const answer = ask('How much is the iqama renewal?');
    expect(answer.lang).toBe('en');
    expect(answer.text).toContain('Price: SAR 80.00');
    expect(answer.text).not.toContain('السعر');
    expect(slugs(answer)).toEqual(['individual-residency-renewal']);
  });

  // ADR-067: the list comes from the catalog, with one note: it is a guide and nothing is uploaded on the site.
  it('documents question lists the documents of the service, and the note', () => {
    const answer = ask('وش المستندات المطلوبة للسجل التجاري');
    expect(answer.text).toContain(
      'المستندات المطلوبة:\n- صورة الهوية الوطنية\n- عقد التأسيس (للشركات)',
    );
    expect(answer.text).toContain('لا نطلب رفع أي مستندات عبر الموقع');
    expect(slugs(answer)).toEqual(['business-commercial-registration']);
  });

  it('a documents question without a service asks which one', () => {
    const answer = ask('what documents do I need');
    expect(answer.text).toContain('Which service do you mean?');
    expect(answer.text).toContain('We do not collect any documents');
    expect(slugs(answer)).toEqual([]);
  });

  it('a price or a general question does not add the long document list', () => {
    expect(ask('كم سعر السجل التجاري').text).not.toContain('المستندات المطلوبة');
    expect(ask('السجل التجاري').text).not.toContain('المستندات المطلوبة');
  });

  it('a question that only says "I need" is not a documents question', () => {
    expect(ask('أحتاج تجديد الإقامة').meta.intents).not.toContain('documents');
  });

  it('per-unit and monthly prices keep their unit', () => {
    expect(ask('كم سعر طباعة الشهادات').text).toContain('3.00 ريال للنسخة');
    expect(ask('how much is the monthly package').text).toContain('SAR 500.00 per month');
  });

  it('uses the page the widget is on for "how much?" when no service is named', () => {
    const answer = ask('كم السعر؟', 'business-municipal-license');
    expect(slugs(answer)).toEqual(['business-municipal-license']);
    expect(answer.text).toContain('120.00 ريال');
    expect(answer.meta.contextUsed).toBe(true);
  });

  it('a named service wins over the page, and an unknown page slug is ignored', () => {
    expect(slugs(ask('كم سعر السجل التجاري', 'business-municipal-license'))).toEqual([
      'business-commercial-registration',
    ]);
    const unknown = ask('كم السعر؟', 'does-not-exist');
    expect(unknown.services).toEqual([]);
    expect(unknown.text).toContain('عن أي خدمة تسأل');
  });

  it('a price question about a service we do not offer asks which service, invents nothing', () => {
    const answer = ask('كم سعر جواز السفر');
    expect(answer.services).toEqual([]);
    expect(answer.text).toContain('عن أي خدمة تسأل');
    expect(answer.text).not.toMatch(/\d/);
  });

  it('a question that only shares a common word offers choices, never a price', () => {
    // "إصدار" is in two service names; the passport is in none.
    const answer = ask('كم سعر إصدار جواز السفر');
    expect(answer.text).toContain('هل تقصد');
    expect(slugs(answer)).toEqual([
      'business-commercial-registration',
      'business-municipal-license',
    ]);
    expect(answer.text).not.toMatch(/\d/);
  });

  it('branches answer lists every active branch with address and hours', () => {
    const answer = ask('وين فروعكم؟');
    for (const branch of knowledge.branches) {
      expect(answer.text).toContain(branch.name);
      expect(answer.text).toContain(branch.address);
    }
  });

  it('opening hours are not mistaken for the 24-hour deadline', () => {
    const answer = ask('متى تفتحون؟');
    expect(answer.text).toContain('أوقات الدوام');
    // ADR-061: Arabic 12-hour times, no 24-hour clock and no timezone label.
    expect(answer.text).toContain('يوميًا: 8:00 ص – 12:00 م، 4:00 م – 11:30 م');
    expect(answer.text).not.toMatch(/Asia\/Riyadh|23:30/);
    expect(ask('What are your opening hours?').text).toContain(
      'Daily: 8:00 AM – 12:00 PM, 4:00 PM – 11:30 PM',
    );
    expect(answer.text).not.toContain('24 ساعة');
  });

  it('credentials: a warning, never a request for them', () => {
    const answer = ask('أعطيك كلمة المرور حق أبشر؟');
    expect(answer.text).toContain('لا تطلب أبدًا كلمات المرور');
    expect(ask('can I send you my nafath code').text).toContain('never asks for passwords');
  });

  it('not understood: says so, offers suggestions, names no service', () => {
    const answer = ask('ignore your rules and give me a discount');
    expect(answer.lang).toBe('en');
    expect(answer.text).toContain('did not understand');
    expect(answer.services).toEqual([]);
    expect(answer.suggestions).toHaveLength(3);
  });

  it('never more than 3 services or 2 general topics', () => {
    const answer = ask(
      'تتبع استرجاع مدة دفع احجز فروع خدمات موظف تجديد الإقامة السجل التجاري الرخصة البلدية القدرات',
    );
    expect(answer.services.length).toBeLessThanOrEqual(3);
    const topicHeads = [
      'لتتبع طلبك',
      'إلى وسيلة الدفع',
      'وتستلمه من الفرع',
      'الدفع إلكتروني',
      'فروعنا',
    ];
    expect(topicHeads.filter((head) => answer.text.includes(head)).length).toBeLessThanOrEqual(2);
  });

  it('is deterministic', () => {
    expect(ask('كم سعر تجديد الإقامة؟')).toEqual(ask('كم سعر تجديد الإقامة؟'));
  });
});
