import { useState } from 'react';
import { riyadhToday, validateRange } from '../../lib/statistics.js';

// Two inline Riyadh dates (من تاريخ / إلى تاريخ, `to` inclusive) and an apply button, for a filter bar (ADR-062).
// Checked here for a quick answer (end before start, future, longer than `maxDays`) and again by the server, which is
// the authority. Native <input type="date">: no picker dependency, the phone's own calendar on mobile.
// `value` is the applied range or null; `onApply({ from, to })` is called with a valid range only.
export function DateRangeFields({ value, onApply, maxDays }) {
  const [from, setFrom] = useState(value?.from ?? '');
  const [to, setTo] = useState(value?.to ?? '');
  const [error, setError] = useState(null);
  const today = riyadhToday();

  const messages = {
    missing: 'اختر تاريخ البداية وتاريخ النهاية.',
    order: 'تاريخ النهاية لا يمكن أن يسبق تاريخ البداية.',
    in_future: 'لا يمكن اختيار تاريخ في المستقبل.',
    too_long: `أقصى مدة للفترة المخصصة ${maxDays} يوماً.`,
  };

  function submit(event) {
    event.preventDefault();
    const code = validateRange(from, to, today, maxDays);
    if (code) {
      setError(messages[code]);
      return;
    }
    setError(null);
    onApply({ from, to });
  }

  const invalid = Boolean(error) || undefined;
  return (
    <form className="date-range" onSubmit={submit} noValidate aria-label="فترة مخصصة">
      <label className="date-range__field">
        <span className="date-range__label">من تاريخ</span>
        <input
          type="date"
          value={from}
          max={to || today}
          aria-invalid={invalid}
          onChange={(e) => setFrom(e.target.value)}
        />
      </label>
      <label className="date-range__field">
        <span className="date-range__label">إلى تاريخ</span>
        <input
          type="date"
          value={to}
          min={from || undefined}
          max={today}
          aria-invalid={invalid}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      <button type="submit" className="btn btn--small date-range__apply">
        تطبيق
      </button>
      {error && (
        <p className="field__error date-range__error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
