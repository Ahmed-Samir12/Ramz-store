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
export function StatCard({ label, value, icon, tone = 'primary', hint, compare, loading = false }) {
  const delta = compare ? periodDelta(compare.current, compare.previous) : null;
  let deltaTone = 'neutral';
  if (delta !== null && delta !== 0) {
    const better = compare.higherIsBetter === false ? delta < 0 : delta > 0;
    deltaTone = better ? 'good' : 'bad';
  }

  return (
    <article className={`kpi kpi--${tone}`} aria-busy={loading || undefined}>
      <div className="kpi__head">
        <span className="kpi__icon">
          <Icon name={icon} size={22} />
        </span>
        <h2 className="kpi__label">{label}</h2>
      </div>
      {loading ? (
        <p className="kpi__value skeleton" aria-hidden="true">
          &nbsp;
        </p>
      ) : (
        <p className="kpi__value">{value ?? '—'}</p>
      )}
      {!loading && delta !== null && (
        <p className={`kpi__delta kpi__delta--${deltaTone}`}>
          {deltaFormat.format(delta)} <span className="muted">عن الفترة السابقة</span>
        </p>
      )}
      {hint && <p className="kpi__hint">{hint}</p>}
    </article>
  );
}
