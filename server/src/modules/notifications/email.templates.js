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

export const EMAIL_KINDS = Object.freeze(Object.keys(KINDS));

const fill = (paragraph, values, escape) =>
  paragraph.replace(/\{(\w+)\}/g, (_, key) => escape(values[key] ?? ''));

// { subject, html, text } for one outbox row. Throws TemplateError for an unknown kind or bad data (a bug upstream,
// never retried). `trackUrl` is the public tracking page (no code or phone in it).
export function render(kind, templateData, { trackUrl }) {
  const template = KINDS[kind];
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
