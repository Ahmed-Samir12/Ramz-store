import { periodDelta } from '../../lib/statistics.js';
import { Icon } from '../Icon.jsx';

const deltaFormat = new Intl.NumberFormat('ar-SA-u-nu-latn', {
  style: 'percent',
  maximumFractionDigits: 0,
  signDisplay: 'exceptZero',
});

// One KPI. `value` is already formatted text. `compare` ({ current, previous, higherIsBetter }) adds the change against
// the previous period of the same length, ONLY when it can be computed honestly (lib/statistics.js periodDelta):
// no previous value means no comparison, never an invented trend.
// `variant`: 'card' (icon, delta pill, label, big number, hint) or 'strip' (compact, one row: icon, label and number;
// used for the money figures under the main cards, T8.8).
export function StatCard({
  label,
  value,
  icon,
  tone = 'primary',
  hint,
  compare,
  loading = false,
  variant = 'card',
}) {
  const delta = compare ? periodDelta(compare.current, compare.previous) : null;
  let deltaTone = 'neutral';
  if (delta !== null && delta !== 0) {
    const better = compare.higherIsBetter === false ? delta < 0 : delta > 0;
    deltaTone = better ? 'good' : 'bad';
  }
  const deltaArrow = delta > 0 ? '▲' : delta < 0 ? '▼' : '';

  return (
    <article className={`kpi kpi--${tone} kpi--${variant}`} aria-busy={loading || undefined}>
      <span className="kpi__icon">
        <Icon name={icon} size={variant === 'strip' ? 20 : 22} />
      </span>
      <div className="kpi__body">
        <h2 className="kpi__label">{label}</h2>
        {loading ? (
          <p className="kpi__value skeleton" aria-hidden="true">
            &nbsp;
          </p>
        ) : (
          <p className="kpi__value">{value ?? '—'}</p>
        )}
        {hint && <p className="kpi__hint">{hint}</p>}
      </div>
      {!loading && delta !== null && (
        <p className={`kpi__delta kpi__delta--${deltaTone}`}>
          <span aria-hidden="true">{deltaArrow}</span>
          {deltaFormat.format(delta)} <span className="kpi__delta-note">عن الفترة السابقة</span>
        </p>
      )}
    </article>
  );
}
