import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/http.js';
import { Field } from '../components/Field.jsx';
import { QueryBoundary } from '../components/QueryBoundary.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useSubmit } from '../hooks/useSubmit.js';
import { formatSar } from '../lib/format.js';
import { formMessage, issuesOf } from '../lib/apiErrors.js';
import { DynamicForm } from '../components/DynamicForm.jsx';
import { newIdempotencyKey } from '../lib/idempotencyKey.js';
import { estimateTotal } from '../lib/pricing.js';
import { PriceSummary } from '../components/PriceSummary.jsx';
import { TicketSummary } from '../components/TicketSummary.jsx';
import { Breadcrumbs } from '../components/Breadcrumbs.jsx';

function initialDetails(fields) {
  return Object.fromEntries(
    fields.map((field) => [field.name, field.type === 'checkbox' ? false : '']),
  );
}

// Customer fields and service fields live in separate maps, so a service field named
// "phone" or "email" can never show its error on the customer fields.
function splitErrors(error) {
  const customer = {};
  const details = {};
  let detailsGeneral = '';

  for (const issue of issuesOf(error)) {
    const [head, name] = issue.path.split('.');

    if (head === 'details') {
      if (name) details[name] ??= issue.text;
      else detailsGeneral ||= issue.text;
    } else if (head) {
      customer[head] ??= issue.text;
    }
  }

  return { customer, details, detailsGeneral };
}

function BookingForm({ service, branches }) {
  const [customer, setCustomer] = useState({
    fullName: '',
    phone: '',
    email: '',
  });

  const [details, setDetails] = useState(() => initialDetails(service.formSchema.fields));

  const [branchId, setBranchId] = useState('');
  const [website, setWebsite] = useState('');
  const [created, setCreated] = useState(null);

  // One key per form: a double click or a retry of the same request returns the same ticket.
  const idempotencyKey = useRef(null);
  if (idempotencyKey.current === null) idempotencyKey.current = newIdempotencyKey();

  const submit = useSubmit(async (body) => {
    try {
      const result = await api.post('/bookings', body, {
        'Idempotency-Key': idempotencyKey.current,
      });
      setCreated(result);
      return result;
    } catch (error) {
      // The key now belongs to a different request: the next attempt starts a new one.
      if (error.code === 'IDEMPOTENCY_CONFLICT') idempotencyKey.current = newIdempotencyKey();
      throw error;
    }
  });

  // A preview of the total that follows the quantity field; the server calculates the real one.
  const estimate = estimateTotal(service, details);

  const {
    customer: customerErrors,
    details: detailsErrors,
    detailsGeneral,
  } = splitErrors(submit.error);

  function updateCustomer(name, value) {
    setCustomer((current) => ({
      ...current,
      [name]: value,
    }));
  }

  function updateDetail(name, value) {
    setDetails((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (!branchId || branches.length === 0) return;

    await submit.run({
      serviceSlug: service.slug,
      branchId: Number(branchId),
      fullName: customer.fullName,
      phone: customer.phone,
      email: customer.email,
      details,
      website,
    });
  }

  if (created) {
    return (
      <section className="booking-success" aria-labelledby="booking-success-title">
        <p className="booking-success__mark" aria-hidden="true">
          ✓
        </p>

        <h1 id="booking-success-title">تم استلام طلبك بنجاح</h1>

        <p>احتفظ برقم الطلب للرجوع إليه:</p>

        <p className="booking-success__code" dir="ltr">
          {created.publicCode}
        </p>

        <TicketSummary ticket={created} />

        <p className="muted">لمعرفة حالة طلبك لاحقاً، استخدم رقم الطلب مع رقم جوالك.</p>

        <div className="actions booking-success__actions">
          <Link to="/track" className="btn">
            تتبع طلبك
          </Link>
          <Link to="/" className="btn btn--ghost">
            العودة للرئيسية
          </Link>
        </div>
      </section>
    );
  }

  return (
    <form className="form booking-form" onSubmit={handleSubmit}>
      <section className="booking-notice" aria-labelledby="booking-notice-title">
        <h2 id="booking-notice-title">تنبيه مهم لحماية بياناتك</h2>
        <p>
          لا تدخل أي كلمة مرور أو رمز تحقق خاص بأبشر أو نفاذ أو قوى أو أي منصة حكومية. المنصة لا
          تطلب هذه البيانات نهائياً.
        </p>
      </section>

      <section aria-labelledby="customer-title">
        <h2 id="customer-title" className="section-title">
          بيانات التواصل
        </h2>

        <Field
          label="الاسم الكامل"
          name="fullName"
          value={customer.fullName}
          onChange={updateCustomer}
          autoComplete="name"
          maxLength={80}
          required
          error={customerErrors.fullName}
        />

        <Field
          label="رقم الجوال"
          name="phone"
          type="tel"
          value={customer.phone}
          onChange={updateCustomer}
          autoComplete="tel"
          maxLength={32}
          inputMode="tel"
          dir="ltr"
          required
          error={customerErrors.phone}
          hint="مثال: 05xxxxxxxx أو +9665xxxxxxxx"
        />

        <Field
          label="البريد الإلكتروني"
          name="email"
          type="email"
          value={customer.email}
          onChange={updateCustomer}
          autoComplete="email"
          maxLength={254}
          dir="ltr"
          required
          error={customerErrors.email}
        />
      </section>

      <section aria-labelledby="details-title">
        <h2 id="details-title" className="section-title">
          تفاصيل الخدمة
        </h2>

        <DynamicForm
          fields={service.formSchema.fields}
          values={details}
          errors={detailsErrors}
          onChange={updateDetail}
        />

        {detailsGeneral && (
          <p className="field__error" role="alert">
            {detailsGeneral}
          </p>
        )}
      </section>

      <section aria-labelledby="branch-title">
        <h2 id="branch-title" className="section-title">
          اختر الفرع
        </h2>

        {branches.length === 0 ? (
          <p className="alert" role="alert">
            لا توجد فروع متاحة للحجز حالياً.
          </p>
        ) : (
          <fieldset className="branch-options">
            <legend className="sr-only">الفروع المتاحة</legend>

            {branches.map((branch) => (
              <label className="branch-option" key={branch.id}>
                <input
                  type="radio"
                  name="branchId"
                  value={branch.id}
                  checked={branchId === String(branch.id)}
                  onChange={(event) => setBranchId(event.target.value)}
                  required
                />

                <span className="branch-option__content">
                  <strong>{branch.nameAr}</strong>
                  <span>{branch.addressAr}</span>
                  <span>{branch.workingHours}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {customerErrors.branchId && (
          <p className="field__error" role="alert">
            {customerErrors.branchId}
          </p>
        )}
      </section>

      {/* Honeypot: hidden from people, but available to basic bots. */}
      <div className="booking-honeypot" aria-hidden="true">
        <label htmlFor="booking-website">Website</label>
        <input
          id="booking-website"
          name="website"
          type="text"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
          tabIndex="-1"
          autoComplete="off"
        />
      </div>

      <PriceSummary service={service} estimate={estimate} />

      {submit.error && (
        <div className="alert" role="alert">
          {formMessage(submit.error)}
          {submit.error.requestId && (
            <p>
              رقم المتابعة: <span dir="ltr">{submit.error.requestId}</span>
            </p>
          )}
        </div>
      )}

      <button type="submit" className="btn" disabled={submit.busy || branches.length === 0}>
        {submit.busy ? 'جارٍ إرسال الطلب…' : 'تأكيد الطلب'}
      </button>
    </form>
  );
}

export function Booking() {
  const { slug } = useParams();
  const query = useApi(`/services/${encodeURIComponent(slug)}/booking-options`);

  usePageTitle(query.data?.service.nameAr ? `حجز ${query.data.service.nameAr}` : 'حجز الخدمة');

  return (
    <div className="wrap">
      <QueryBoundary query={query}>
        {({ service, branches }) => (
          <>
            <Breadcrumbs
              items={[
                { label: 'الرئيسية', to: '/' },
                { label: service.nameAr, to: `/s/${service.slug}` },
                { label: 'الحجز' },
              ]}
            />

            <header className="booking-header">
              <p className="muted">{service.groupNameAr}</p>
              <h1>حجز {service.nameAr}</h1>
              <p>{service.descriptionAr}</p>

              <p className="price price--large">
                {formatSar(service.priceHalalas)}
                {service.priceUnitLabel ? ` / ${service.priceUnitLabel}` : ''}
              </p>
            </header>

            <BookingForm key={service.slug} service={service} branches={branches} />
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
