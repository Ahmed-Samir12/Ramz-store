import { useEffect, useRef, useState } from 'react';
import { api } from '../api/http.js';
import { Field } from './Field.jsx';
import { Icon } from './Icon.jsx';
import { useSubmit } from '../hooks/useSubmit.js';
import { fieldErrors, formMessage } from '../lib/apiErrors.js';
import { toLatinDigits } from '../lib/digits.js';
import { newIdempotencyKey } from '../lib/idempotencyKey.js';

// Same limits as the server (service-requests.policy.js). The server checks everything again: these checks are only
// so the customer sees a problem before sending.
export const LIMITS = {
  fullName: [2, 80],
  requestedName: [2, 120],
  description: [10, 1000],
};

// A Saudi mobile in any spelling the server accepts (05.., 5.., 9665.., +9665.., 009665.., spaces and dashes).
// The SERVER normalizes and decides; this only catches typos early.
export function looksLikeSaudiMobile(input) {
  let digits = toLatinDigits(String(input).trim()).replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('966')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return /^5\d{8}$/.test(digits);
}

export function checkRequest(values) {
  const errors = {};
  for (const [name, [min, max]] of Object.entries(LIMITS)) {
    const length = values[name].trim().length;
    if (length === 0) errors[name] = 'هذا الحقل مطلوب.';
    else if (length < min) errors[name] = `اكتب ${min} أحرف على الأقل.`;
    else if (length > max) errors[name] = `الحد الأقصى ${max} حرف.`;
  }
  if (values.phone.trim() === '') errors.phone = 'هذا الحقل مطلوب.';
  else if (!looksLikeSaudiMobile(values.phone)) errors.phone = 'أدخل رقم جوال سعودي صحيحاً.';
  return errors;
}

const EMPTY = { fullName: '', phone: '', requestedName: '', description: '' };

// "خدمة أخرى / لم تجد الخدمة المطلوبة؟" (ADR-066): a customer asks the office to add a service to THIS category. The
// category is fixed by the page (its public slug); the server checks it is an active one. No email, branch, documents or
// files: the office only needs a name and a mobile number to reply on WhatsApp. Not a booking: nothing is paid.
export function ServiceRequestForm({ categorySlug, categoryName, onClose }) {
  const [values, setValues] = useState(EMPTY);
  const [website, setWebsite] = useState(''); // honeypot
  const [clientErrors, setClientErrors] = useState({});
  const [reference, setReference] = useState(null);
  // One key per filled form: a double click or a network retry sends the same request, never a second one.
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const headingRef = useRef(null);
  const doneRef = useRef(null);

  const submit = useSubmit(async (body) => {
    try {
      const data = await api.post('/service-requests', body, { 'Idempotency-Key': idempotencyKey });
      setReference(data.request.reference);
    } catch (error) {
      // The form changed after an attempt the server already saved: the next send is a new request (as the booking).
      if (error.code === 'IDEMPOTENCY_CONFLICT') setIdempotencyKey(newIdempotencyKey());
      throw error;
    }
  });

  // Keyboard and screen-reader users land in the form when it opens, and on the result when it is sent.
  useEffect(() => headingRef.current?.focus(), []);
  useEffect(() => {
    if (reference) doneRef.current?.focus();
  }, [reference]);

  const serverErrors = fieldErrors(submit.error);
  const errors = { ...serverErrors, ...clientErrors };
  const headingId = `request-title-${categorySlug}`;

  function update(name, value) {
    setValues((current) => ({
      ...current,
      [name]: name === 'phone' ? toLatinDigits(value) : value,
    }));
    if (clientErrors[name]) setClientErrors(({ [name]: _gone, ...rest }) => rest);
  }

  async function onSubmit(event) {
    event.preventDefault();
    const found = checkRequest(values);
    setClientErrors(found);
    if (Object.keys(found).length > 0) return;
    await submit.run({
      categorySlug,
      fullName: values.fullName.trim(),
      phone: values.phone.trim(),
      requestedName: values.requestedName.trim(),
      description: values.description.trim(),
      website,
    });
  }

  function another() {
    setValues(EMPTY);
    setReference(null);
    setIdempotencyKey(newIdempotencyKey());
  }

  if (reference) {
    return (
      <section className="svc-request svc-request--done" aria-labelledby={headingId}>
        <span className="svc-request__icon" aria-hidden="true">
          <Icon name="check" size={26} />
        </span>
        <h3 id={headingId} ref={doneRef} tabIndex={-1}>
          تم استلام طلبك
        </h3>
        <p>
          وصلنا طلب إضافة الخدمة، وسيراجعه فريق المكتب ويتواصل معك عبر واتساب على الرقم الذي أدخلته.
        </p>
        <p>
          رقم الطلب:{' '}
          <strong dir="ltr" className="svc-request__ref">
            {reference}
          </strong>
        </p>
        <div className="actions">
          <button type="button" className="btn btn--ghost btn--small" onClick={another}>
            طلب خدمة أخرى
          </button>
          <button type="button" className="btn btn--small" onClick={onClose}>
            إغلاق
          </button>
        </div>
      </section>
    );
  }

  const generalError = submit.error && Object.keys(serverErrors).length === 0;

  return (
    <section className="svc-request" aria-labelledby={headingId}>
      <h3 id={headingId} ref={headingRef} tabIndex={-1}>
        اطلب خدمة غير موجودة في «{categoryName}»
      </h3>
      <p className="muted">
        أخبرنا بالخدمة التي تحتاجها، وسيراجع المكتب طلبك ويتواصل معك. لا نطلب أي مستندات أو كلمات
        مرور.
      </p>
      <form className="form" onSubmit={onSubmit} noValidate aria-labelledby={headingId}>
        <Field
          label="الاسم الكامل"
          name="fullName"
          value={values.fullName}
          onChange={update}
          autoComplete="name"
          maxLength={LIMITS.fullName[1]}
          required
          error={errors.fullName}
        />
        <Field
          label="رقم الجوال"
          name="phone"
          type="tel"
          dir="ltr"
          inputMode="tel"
          autoComplete="tel"
          maxLength={32}
          value={values.phone}
          onChange={update}
          required
          error={errors.phone}
          hint="مثال: 05xxxxxxxx. سنتواصل معك عبر واتساب."
        />
        <Field
          label="اسم الخدمة المطلوبة"
          name="requestedName"
          value={values.requestedName}
          onChange={update}
          autoComplete="off"
          maxLength={LIMITS.requestedName[1]}
          required
          error={errors.requestedName}
        />
        <Field
          label="وصف الخدمة والتفاصيل"
          name="description"
          as="textarea"
          rows={4}
          value={values.description}
          onChange={update}
          maxLength={LIMITS.description[1]}
          required
          error={errors.description}
          hint={`${values.description.length} / ${LIMITS.description[1]} حرف. لا تكتب كلمات مرور أو أرقام هوية.`}
        />

        {/* Honeypot: hidden from people, but available to basic bots. */}
        <div className="booking-honeypot" aria-hidden="true">
          <label htmlFor={`request-website-${categorySlug}`}>Website</label>
          <input
            id={`request-website-${categorySlug}`}
            name="website"
            type="text"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
            tabIndex="-1"
            autoComplete="off"
          />
        </div>

        {generalError && (
          <p className="alert" role="alert">
            {formMessage(submit.error)}
          </p>
        )}

        <div className="actions">
          <button type="submit" className="btn" disabled={submit.busy}>
            {submit.busy ? 'جارٍ الإرسال…' : 'إرسال الطلب'}
          </button>
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={submit.busy}>
            إلغاء
          </button>
        </div>
      </form>
    </section>
  );
}
