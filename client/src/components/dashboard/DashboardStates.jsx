import { formMessage } from '../../lib/apiErrors.js';
import { Icon } from '../Icon.jsx';

// The three states a dashboard block can be in besides "has data". Keeping them here keeps the wording the same on
// every dashboard.

export function DashboardEmptyState({ text }) {
  return (
    <div className="dash-empty">
      <Icon name="grid" size={24} />
      <p>{text}</p>
    </div>
  );
}

// `stale`: data from an earlier answer is still shown, only the refresh failed.
export function DashboardErrorState({ error, stale = false, onRetry }) {
  return (
    <div className="dash-error" role="alert">
      <Icon name="alert" size={20} />
      <p>
        {stale ? 'تعذّر تحديث البيانات، المعروض هو آخر تحديث ناجح. ' : 'تعذّر تحميل البيانات. '}
        {formMessage(error)}
      </p>
      {onRetry && (
        <button type="button" className="btn btn--ghost btn--small" onClick={onRetry}>
          إعادة المحاولة
        </button>
      )}
    </div>
  );
}

export function DashboardSkeleton({ size = 'md', label = 'جارٍ التحميل…' }) {
  return (
    <div className={`skeleton skeleton--block skeleton--${size}`} role="status">
      <span className="sr-only">{label}</span>
    </div>
  );
}
