import { useState } from 'react';
import { api } from '../../api/http.js';
import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import { PeriodSelect } from '../../components/dashboard/PeriodSelect.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formMessage } from '../../lib/apiErrors.js';
import { formatDateTime } from '../../lib/format.js';

const TABS = [
  { key: 'PENDING', label: 'بانتظار المراجعة' },
  { key: 'APPROVED', label: 'منشورة' },
  { key: 'HIDDEN', label: 'محجوبة' },
];

// Customer reviews (T8.8, ADR-058): approve to publish on the homepage, or hide. The words are never edited. Both
// actions can be undone (a hidden review can be approved later and the other way round) and each writes an audit row.
export function ReviewsPage() {
  usePageTitle('آراء العملاء');
  const [status, setStatus] = useState('PENDING');
  const { data, error, loading, reload } = useApi(`/admin/reviews?status=${status}`);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);

  async function decide(id, action) {
    setBusy(id);
    setProblem(null);
    try {
      await api.post(`/admin/reviews/${id}/${action}`);
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(null);
      reload();
    }
  }

  const reviews = data?.reviews ?? [];

  return (
    <>
      <DashboardHeader
        title="آراء العملاء"
        subtitle="راجع آراء العملاء قبل نشرها في الصفحة الرئيسية. لا يمكن تعديل الكلمات: انشر الرأي أو احجبه."
      >
        <PeriodSelect label="حالة الآراء" options={TABS} value={status} onChange={setStatus} />
      </DashboardHeader>

      {loading && !data && (
        <p className="state" role="status">
          جارٍ التحميل…
        </p>
      )}
      {error && (
        <p className="alert" role="alert">
          {formMessage(error)}
        </p>
      )}
      {problem && (
        <p className="alert" role="alert">
          {formMessage(problem)}
        </p>
      )}

      {data && reviews.length === 0 && (
        <div className="dash-empty dash-panel">
          <p>لا توجد آراء في هذه القائمة.</p>
        </div>
      )}

      {reviews.length > 0 && (
        <ul className="review-queue" aria-label="الآراء">
          {reviews.map((r) => (
            <li key={r.id} className="review-item">
              <div className="review-item__head">
                <strong>{r.name}</strong>
                <span className="review-item__stars" aria-hidden="true">
                  {'★'.repeat(r.rating)}
                  <span className="review-item__stars-off">{'★'.repeat(5 - r.rating)}</span>
                </span>
                <span className="sr-only">التقييم {r.rating} من 5</span>
              </div>
              <blockquote className="review-item__text">{r.text}</blockquote>
              <p className="review-item__meta muted">
                {r.service} · <span dir="ltr">{r.ticketCode}</span> · {formatDateTime(r.createdAt)}
                {r.decidedBy && ` · قرار: ${r.decidedBy}`}
              </p>
              <div className="review-item__actions">
                {r.status !== 'APPROVED' && (
                  <button
                    type="button"
                    className="btn btn--small"
                    disabled={busy === r.id}
                    onClick={() => decide(r.id, 'approve')}
                  >
                    نشر
                  </button>
                )}
                {r.status !== 'HIDDEN' && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    disabled={busy === r.id}
                    onClick={() => decide(r.id, 'hide')}
                  >
                    حجب
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
