import { useId, useState } from 'react';
import { MAX_CUSTOM_DAYS, riyadhToday, validateRange } from '../../lib/statistics.js';

const ERRORS = {
  missing: 'اختر تاريخ البداية وتاريخ النهاية.',
  order: 'تاريخ البداية يجب أن يسبق تاريخ النهاية أو يساويه.',
  in_future: 'لا يمكن اختيار تاريخ في المستقبل.',
  too_long: `أقصى مدة للفترة المخصصة ${MAX_CUSTOM_DAYS} يوماً.`,
};

// A custom reporting period (ADR-047): two Riyadh dates, "to" inclusive, at most 366 days, not in the future. Checked
// here for a quick answer and again by the server (GET /admin/statistics/*?from=&to=), which is the authority.
// `value` is the applied range ({ from, to }) or null; `onApply(range)` applies a valid one.
export function CustomRange({ value, onApply }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(value?.from ?? '');
  const [to, setTo] = useState(value?.to ?? '');
  const [error, setError] = useState(null);
  const today = riyadhToday();

  function submit(event) {
    event.preventDefault();
    const code = validateRange(from, to, today);
    if (code) {
      setError(ERRORS[code]);
      return;
    }
    setError(null);
    setOpen(false);
    onApply({ from, to });
  }

  return (
    <div className="custom-range">
      <button
        type="button"
        className="segmented__option custom-range__toggle"
        aria-pressed={Boolean(value)}
        aria-expanded={open}
        aria-controls={`${id}-form`}
        onClick={() => setOpen((v) => !v)}
      >
        فترة مخصصة
      </button>
      {open && (
        <form
          id={`${id}-form`}
          className="custom-range__form"
          onSubmit={submit}
          noValidate
          aria-label="فترة مخصصة"
        >
          <label className="field">
            <span className="field__label">من</span>
            <input
              type="date"
              value={from}
              max={to || today}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field__label">إلى</span>
            <input
              type="date"
              value={to}
              min={from || undefined}
              max={today}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          {error && (
            <p className="field__error" role="alert">
              {error}
            </p>
          )}
          <div className="custom-range__actions">
            <button type="submit" className="btn btn--small">
              عرض
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
            >
              إلغاء
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
