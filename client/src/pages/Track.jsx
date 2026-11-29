import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/http.js';
import { Field } from '../components/Field.jsx';
import { useSubmit } from '../hooks/useSubmit.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { fieldErrors, formMessage } from '../lib/apiErrors.js';
import { toLatinDigits } from '../lib/digits.js';
import { formatDateTime } from '../lib/format.js';
import { statusInfo, ticketTimes } from '../lib/ticketStatus.js';

function TicketResult({ ticket }) {
  const heading = useRef(null);
  const info = statusInfo(ticket.status);

  // Move the keyboard and screen reader focus to the answer, so nobody has to hunt for it.
  useEffect(() => {
    heading.current?.focus();
  }, [ticket]);

  return (
    <section className="track-result" aria-labelledby="track-result-title">
      <p className={`track-status track-status--${info.tone}`}>{info.label}</p>

      <h2 id="track-result-title" ref={heading} tabIndex={-1}>
        {ticket.serviceName}
      </h2>

      {info.note && <p className="track-note">{info.note}</p>}

      <dl className="track-facts">
        <div>
          <dt>رقم الطلب</dt>
          <dd dir="ltr">{ticket.publicCode}</dd>
        </div>
        <div>
          <dt>الفرع</dt>
          <dd>{ticket.branchName}</dd>
        </div>
        {ticketTimes(ticket).map((time) => (
          <div key={time.label}>
            <dt>{time.label}</dt>
            <dd>{formatDateTime(time.value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Track() {
  usePageTitle('تتبع الطلب');

  const [form, setForm] = useState({ publicCode: '', phone: '' });
  const [ticket, setTicket] = useState(null);

  // POST, not a link with the code in it: the code and the phone must never appear in a URL or in the history.
  const submit = useSubmit(async (body) => {
    setTicket(null);
    const result = await api.post('/track', body);
    setTicket(result.ticket);
  });

  const errors = fieldErrors(submit.error);

  function update(name, value) {
    // Customers type Arabic digits and lower-case letters: fix them here, the server accepts both anyway.
    setForm((current) => ({
      ...current,
      [name]: name === 'phone' ? toLatinDigits(value) : value.toUpperCase(),
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    await submit.run({ publicCode: form.publicCode.trim(), phone: form.phone.trim() });
  }

  return (
    <div className="wrap">
      <header className="booking-header">
        <h1>تتبع طلبك</h1>
        <p>أدخل رقم الطلب الذي ظهر لك بعد الحجز، ورقم الجوال الذي استخدمته في الحجز.</p>
      </header>

      <form className="form track-form" onSubmit={handleSubmit} noValidate>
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
          hint="مثال: 05xxxxxxxx أو +9665xxxxxxxx"
        />

        {submit.error && !errors.publicCode && !errors.phone && (
          <div className="alert" role="alert">
            {formMessage(submit.error)}
            {submit.error.requestId && (
              <p>
                رقم المتابعة: <span dir="ltr">{submit.error.requestId}</span>
              </p>
            )}
          </div>
        )}

        <button type="submit" className="btn btn--gold" disabled={submit.busy}>
          {submit.busy ? 'جارٍ البحث…' : 'عرض حالة الطلب'}
        </button>
      </form>

      {ticket && <TicketResult ticket={ticket} />}

      <p className="muted track-help">
        لم تحجز بعد؟ <Link to="/">تصفح الخدمات</Link>
      </p>
    </div>
  );
}
