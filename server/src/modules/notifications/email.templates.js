// The three customer emails (ADR-014, T5.4, ADR-040), rendered ONLY from the outbox row's template_data. Pure: no
// database, no network, no clock. Arabic, right-to-left, an HTML part and a plain-text part with the same facts.
//
// Every value in template_data was typed by a customer (name) or an admin (service, branch): it is untrusted. It is
// validated, stripped of control and bidi characters, and HTML-escaped. The subject is fixed text plus the ticket code,
// and the code must match the ticket-code pattern, so nothing typed by anyone can reach a header.
import { z } from 'zod';
import { ticketCode } from '../../shared/schemas.js';
import { cleanText } from '../../shared/text.js';

export const BRAND = 'شركة الرمز الرقمية للخدمات العامة والتعقيب';

export class TemplateError extends Error {
  constructor(reason) {
    super(`email template data is invalid (${reason})`); // never the data itself: it holds a name
    this.name = 'TemplateError';
    this.reason = reason;
  }
}

const text = (max) => z.string().max(max);

// What the three writers put in template_data (payments, timeout and refunds repositories).
const dataSchema = z.object({
  customerName: text(200),
  publicCode: ticketCode,
  serviceName: text(300),
  branchName: text(200),
  amountHalalas: z.number().int().min(0).max(2_147_483_647),
});

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

// 12345 -> "123.45 ر.س" with integer arithmetic only (ADR-004).
export function formatSar(halalas) {
  const riyals = Math.floor(halalas / 100);
  const rest = String(halalas % 100).padStart(2, '0');
  return `${riyals}.${rest} ر.س`;
}

// Each kind: a subject (fixed text + code), and the body as a list of paragraphs. A paragraph is plain text with
// {placeholders}; values are inserted AFTER escaping for HTML and as-is (cleaned) for the text part.
const KINDS = {
  BOOKING_CONFIRMED: {
    subject: (d) => `تأكيد حجزك ${d.publicCode} - ${BRAND}`,
    heading: 'تم تأكيد حجزك',
    paragraphs: [
      'مرحباً {customerName}،',
      'استلمنا دفعتك وأكّدنا حجزك. سننجز خدمتك خلال 24 ساعة من الدفع، وإذا لم ننجزها خلال هذه المدة نردّ المبلغ إليك تلقائياً.',
    ],
    facts: (d) => [
      ['رقم الطلب', d.publicCode],
      ['الخدمة', d.serviceName],
      ['الفرع', d.branchName],
      ['المبلغ المدفوع', formatSar(d.amountHalalas)],
    ],
  },
  TICKET_TIMED_OUT: {
    subject: (d) => `تعذّر إنجاز طلبك ${d.publicCode} وسنردّ المبلغ - ${BRAND}`,
    heading: 'نعتذر، لم نتمكن من إنجاز طلبك في الوقت المحدد',
    paragraphs: [
      'مرحباً {customerName}،',
      'لم نتمكن من إنجاز طلبك خلال 24 ساعة من الدفع، لذلك بدأنا ردّ المبلغ المدفوع إليك تلقائياً. سنرسل لك رسالة أخرى عند اكتمال الردّ.',
      'قد يستغرق ظهور المبلغ في حسابك عدة أيام عمل حسب البنك.',
    ],
    facts: (d) => [
      ['رقم الطلب', d.publicCode],
      ['الخدمة', d.serviceName],
      ['الفرع', d.branchName],
      ['المبلغ المدفوع', formatSar(d.amountHalalas)],
    ],
  },
  TICKET_REFUNDED: {
    subject: (d) => `تم ردّ مبلغ طلبك ${d.publicCode} - ${BRAND}`,
    heading: 'تم ردّ المبلغ',
    paragraphs: [
      'مرحباً {customerName}،',
      'أعدنا المبلغ الموضح أدناه إلى وسيلة الدفع التي استخدمتها.',
      'قد يستغرق ظهور المبلغ في حسابك عدة أيام عمل حسب البنك.',
    ],
    facts: (d) => [
      ['رقم الطلب', d.publicCode],
      ['الخدمة', d.serviceName],
      ['الفرع', d.branchName],
      ['المبلغ المردود', formatSar(d.amountHalalas)],
    ],
  },
};

// ---- staff emails (ADR-047): a staff member's own email change ----------------------------------------------------
// The confirmation LINK is never stored: template_data holds only the token, and the link is built here from the
// server's own origin (the tracking URL's origin = BASE_URL), so a row cannot point anybody to another site. The token
// sits in the URL FRAGMENT (#token=...): browsers never send a fragment to a server, so it is not in access logs,
// proxies or a Referer header. The page reads it and posts it from the logged-in session (confirmation needs the
// session of the same account, so a leaked link alone does nothing).
export const EMAIL_CHANGE_TOKEN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
export const EMAIL_CHANGE_HOURS = 24;

const staffName = text(200);
const staffSchemas = {
  STAFF_EMAIL_CONFIRM: z.object({
    fullName: staffName,
    token: z.string().regex(EMAIL_CHANGE_TOKEN),
  }),
  STAFF_EMAIL_CHANGE_NOTICE: z.object({ fullName: staffName, maskedEmail: text(254) }),
};

// "sara.k@ramz.test" -> "s***@ramz.test": the notice to the OLD address says which address was asked for without
// writing it out in full (the old mailbox may no longer be only theirs).
export function maskEmail(email) {
  const [local, domain] = String(email).split('@');
  return `${(local ?? '').slice(0, 1)}***@${domain ?? ''}`;
}

const STAFF_KINDS = {
  STAFF_EMAIL_CONFIRM: {
    subject: () => `تأكيد بريدك الإلكتروني الجديد - ${BRAND}`,
    heading: 'أكّد بريدك الإلكتروني الجديد',
    paragraphs: (d) => [
      `مرحباً ${d.fullName}،`,
      'طُلب تغيير البريد الإلكتروني لحسابك في نظام الموظفين إلى هذا البريد. لن يتغيّر شيء حتى تفتح الرابط أدناه وأنت مسجّل الدخول في حسابك.',
      `ينتهي الرابط بعد ${EMAIL_CHANGE_HOURS} ساعة. إذا لم تطلب هذا التغيير فتجاهل هذه الرسالة.`,
    ],
    link: {
      label: 'تأكيد البريد الجديد',
      url: (origin, d) => `${origin}/me/confirm-email#token=${d.token}`,
    },
  },
  STAFF_EMAIL_CHANGE_NOTICE: {
    subject: () => `طلب تغيير بريد حسابك - ${BRAND}`,
    heading: 'طُلب تغيير بريد حسابك',
    paragraphs: (d) => [
      `مرحباً ${d.fullName}،`,
      `طُلب من داخل حسابك تغيير البريد الإلكتروني إلى ${d.maskedEmail}. سيبقى بريدك الحالي هو بريد الدخول حتى يُؤكَّد الجديد.`,
      'إذا لم تطلب ذلك فغيّر كلمة المرور فوراً من صفحة «حسابي» وأبلغ مدير النظام.',
    ],
    link: null,
  },
};

function renderStaff(kind, templateData, { trackUrl }) {
  const template = STAFF_KINDS[kind];
  const parsed = staffSchemas[kind].safeParse(templateData);
  if (!parsed.success) throw new TemplateError('invalid_data');
  const d = {
    ...parsed.data,
    fullName: cleanText(parsed.data.fullName).slice(0, 80) || 'زميلنا',
    ...(parsed.data.maskedEmail !== undefined && {
      maskedEmail: cleanText(parsed.data.maskedEmail).slice(0, 120),
    }),
  };
  const origin = new URL(trackUrl).origin;
  const link = template.link && { label: template.link.label, url: template.link.url(origin, d) };
  const subject = template.subject(d);
  const paragraphs = template.paragraphs(d);

  const textBody = [
    template.heading,
    '',
    ...paragraphs,
    ...(link ? ['', `${link.label}: ${link.url}`] : []),
    '',
    BRAND,
  ].join('\n');
  const html =
    `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>` +
    `<body style="margin:0;padding:24px;background:#f6f5fb;font-family:Tahoma,Arial,sans-serif;color:#1f1d3d" dir="rtl">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;text-align:right">` +
    `<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(template.heading)}</h1>` +
    paragraphs
      .map((p) => `<p style="line-height:1.7;margin:0 0 12px"><bdi>${escapeHtml(p)}</bdi></p>`)
      .join('') +
    (link
      ? `<p style="margin:16px 0"><a href="${escapeHtml(link.url)}" style="display:inline-block;background:#5141c8;` +
        `color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none">${escapeHtml(link.label)}</a></p>`
      : '') +
    `<p style="color:#65678a;font-size:13px;margin:0">${escapeHtml(BRAND)}</p>` +
    `</div></body></html>`;
  return { subject, html, text: textBody };
}

export const EMAIL_KINDS = Object.freeze([...Object.keys(KINDS), ...Object.keys(STAFF_KINDS)]);

const fill = (paragraph, values, escape) =>
  paragraph.replace(/\{(\w+)\}/g, (_, key) => escape(values[key] ?? ''));

// { subject, html, text } for one outbox row. Throws TemplateError for an unknown kind or bad data (a bug upstream,
// never retried). `trackUrl` is the public tracking page (no code or phone in it).
export function render(kind, templateData, { trackUrl }) {
  if (Object.hasOwn(STAFF_KINDS, kind)) return renderStaff(kind, templateData, { trackUrl });
  const template = Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined;
  if (!template) throw new TemplateError('unknown_kind');
  const parsed = dataSchema.safeParse(templateData);
  if (!parsed.success) throw new TemplateError('invalid_data');

  // Control characters become spaces, bidi controls disappear (shared with the WhatsApp message).
  const d = {
    ...parsed.data,
    customerName: cleanText(parsed.data.customerName).slice(0, 80) || 'عميلنا العزيز',
    serviceName: cleanText(parsed.data.serviceName).slice(0, 120),
    branchName: cleanText(parsed.data.branchName).slice(0, 80),
  };
  const subject = template.subject(d);
  const facts = template.facts(d);
  const link = new URL(trackUrl).toString(); // throws for a broken BASE_URL (config error, caught at startup tests)

  const textBody = [
    template.heading,
    '',
    ...template.paragraphs.map((p) => fill(p, d, String)),
    '',
    ...facts.map(([label, value]) => `${label}: ${value}`),
    '',
    `تابع طلبك برقم الطلب ورقم جوالك: ${link}`,
    '',
    BRAND,
  ].join('\n');

  const rows = facts
    .map(
      ([label, value]) =>
        `<tr><td style="padding:4px 0 4px 16px;color:#65678a">${escapeHtml(label)}</td>` +
        `<td style="padding:4px 0;font-weight:bold"><bdi>${escapeHtml(value)}</bdi></td></tr>`,
    )
    .join('');
  const html =
    `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>` +
    `<body style="margin:0;padding:24px;background:#f6f5fb;font-family:Tahoma,Arial,sans-serif;color:#1f1d3d" dir="rtl">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;text-align:right">` +
    `<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(template.heading)}</h1>` +
    template.paragraphs
      .map((p) => `<p style="line-height:1.7;margin:0 0 12px">${fill(p, d, escapeHtml)}</p>`)
      .join('') +
    `<table role="presentation" style="border-collapse:collapse;margin:8px 0 16px">${rows}</table>` +
    `<p style="margin:0 0 16px"><a href="${escapeHtml(link)}" style="color:#5141c8">تابع طلبك</a>` +
    ` (برقم الطلب ورقم جوالك)</p>` +
    `<p style="color:#65678a;font-size:13px;margin:0">${escapeHtml(BRAND)}</p>` +
    `</div></body></html>`;

  return { subject, html, text: textBody };
}
