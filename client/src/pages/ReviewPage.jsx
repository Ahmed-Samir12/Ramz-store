import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/http.js';
import { CheckboxField, Field } from '../components/Field.jsx';
import { Icon } from '../components/Icon.jsx';
import { useSubmit } from '../hooks/useSubmit.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { fieldErrors, formMessage } from '../lib/apiErrors.js';
import { toLatinDigits } from '../lib/digits.js';

const TEXT_MAX = 600; // same limit as the server (reviews.policy.js)
const RATING_LABELS = ['', 'سيئة', 'مقبولة', 'جيدة', 'جيدة جداً', 'ممتازة'];

// "شاركنا رأيك" (T8.8, ADR-058). Only a customer with a completed ticket can post: the ticket code and the phone prove
// it, as on the tracking page. The review is published only after an admin approves it, and the page says so.
export function ReviewPage() {
  usePageTitle(
    'شاركنا رأيك',
    'قيّم خدمتنا بعد اكتمال طلبك، وشاركنا رأيك ليظهر في الصفحة الرئيسية بعد مراجعته.',
  );
  const [form, setForm] = useState({
    publicCode: '',
    phone: '',
    displayName: '',
    rating: 0,
    text: '',
    consent: false,
  });
  const [website, setWebsite] = useState('');
  const [sent, setSent] = useState(false);

  const submit = useSubmit(async (body) => {
    await api.post('/reviews', body);
    setSent(true);
  });
  const errors = fieldErrors(submit.error);
  const [ratingMissing, setRatingMissing] = useState(false);

  function update(name, value) {
    setForm((current) => ({
      ...current,
      [name]:
        name === 'phone'
          ? toLatinDigits(value)
          : name === 'publicCode'
            ? value.toUpperCase()
            : value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!form.rating) {
      setRatingMissing(true);
      return;
    }
    setRatingMissing(false);
    await submit.run({
      publicCode: form.publicCode.trim(),
      phone: form.phone.trim(),
      displayName: form.displayName.trim(),
      rating: form.rating,
      text: form.text,
      consent: form.consent,
      website,
    });
  }

  if (sent) {
    return (
      <div className="wrap">
        <section className="review-done" aria-labelledby="review-done-title">
          <span className="review-done__icon" aria-hidden="true">
            <Icon name="check" size={30} />
          </span>
          <h1 id="review-done-title">شكراً لمشاركتك رأيك</h1>
          <p className="muted">وصلنا رأيك، وسيظهر في الصفحة الرئيسية بعد مراجعته من فريقنا.</p>
          <Link className="btn" to="/">
            العودة للرئيسية
          </Link>
        </section>
      </div>
    );
  }

  const shownError = submit.error && Object.keys(errors).length === 0;

  return (
    <div className="wrap">
      <header className="svc-head">
        <span className="svc-head__icon tone-purple" aria-hidden="true">
          <Icon name="quote" size={30} />
        </span>
        <div>
          <h1>شاركنا رأيك</h1>
          <p className="muted">
            لعملائنا الذين اكتمل طلبهم. أدخل رقم الطلب ورقم الجوال الذي حجزت به، ثم اكتب رأيك.
          </p>
        </div>
      </header>

      <form className="form review-form" onSubmit={handleSubmit} noValidate>
        <div className="review-form__row">
          <Field
            label="رقم الطلب"
            name="publicCode"
            value={form.publicCode}
            onChange={update}
            dir="ltr"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={20}
            required
            error={errors.publicCode}
            hint="مثال: RZ-ABCD2345"
          />
          <Field
            label="رقم الجوال"
            name="phone"
            type="tel"
            value={form.phone}
            onChange={update}
            dir="ltr"
            inputMode="tel"
            autoComplete="tel"
            maxLength={32}
            required
            error={errors.phone}
            hint="لا يظهر للآخرين"
          />
        </div>

        <fieldset
          className="rating-input"
          aria-describedby={ratingMissing ? 'rating-error' : undefined}
        >
          <legend>تقييمك للخدمة</legend>
          <div className="rating-input__stars">
            {[1, 2, 3, 4, 5].map((value) => (
              <label key={value} className="rating-input__star" title={RATING_LABELS[value]}>
                <input
                  type="radio"
                  name="rating"
                  value={value}
                  checked={form.rating === value}
                  onChange={() => update('rating', value)}
                />
                <span aria-hidden="true">★</span>
                <span className="sr-only">
                  {value} من 5 ({RATING_LABELS[value]})
                </span>
              </label>
            ))}
          </div>
          {form.rating > 0 && <p className="rating-input__label">{RATING_LABELS[form.rating]}</p>}
          {(ratingMissing || errors.rating) && (
            <p id="rating-error" className="field__error" role="alert">
              اختر تقييماً من 1 إلى 5 نجوم.
            </p>
          )}
        </fieldset>

        <Field
          label="رأيك"
          name="text"
          as="textarea"
          rows={5}
          value={form.text}
          onChange={update}
          maxLength={TEXT_MAX}
          required
          error={errors.text}
          hint={`${form.text.length} / ${TEXT_MAX} حرف. بدون روابط أو أرقام هواتف.`}
        />

        <Field
          label="الاسم الذي يظهر مع رأيك"
          name="displayName"
          value={form.displayName}
          onChange={update}
          maxLength={40}
          autoComplete="off"
          required
          error={errors.displayName}
          hint="مثال: نورة ع. (يمكنك كتابة الاسم الأول فقط)"
        />

        <CheckboxField
          label="أوافق على نشر رأيي وتقييمي والاسم الذي كتبته في موقع الشركة."
          name="consent"
          checked={form.consent}
          onChange={update}
          error={errors.consent ? 'الموافقة على النشر مطلوبة لإرسال رأيك.' : undefined}
        />

        {/* Honeypot: hidden from people, but available to basic bots. */}
        <div className="booking-honeypot" aria-hidden="true">
          <label htmlFor="review-website">Website</label>
          <input
            id="review-website"
            name="website"
            type="text"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
            tabIndex="-1"
            autoComplete="off"
          />
        </div>

        {shownError && (
          <div className="alert" role="alert">
            {formMessage(submit.error)}
          </div>
        )}

        <button type="submit" className="btn" disabled={submit.busy}>
          {submit.busy ? 'جارٍ الإرسال…' : 'إرسال الرأي'}
        </button>
        <p className="muted review-form__note">
          يُنشر رأيك بعد مراجعته. لا نعدّل كلماتك، وقد نحجب ما يحتوي إساءة أو بيانات شخصية.
        </p>
      </form>
    </div>
  );
}
