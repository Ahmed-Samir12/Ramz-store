import { Link } from 'react-router';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { usePolling } from '../../hooks/usePolling.js';
import { formMessage } from '../../lib/apiErrors.js';

const POLL_MS = 30_000;

export function AdminOverviewPage() {
  usePageTitle('نظرة عامة');

  const { data, error } = usePolling('/admin/availability', POLL_MS);

  const branches = data?.branches ?? [];

  const waiting = branches.reduce((total, branch) => total + branch.waiting, 0);

  const waitingLong = branches.reduce((total, branch) => total + branch.waitingLong, 0);

  const delayedBranches = branches.filter((branch) => branch.waitingLong > 0);

  return (
    <section aria-labelledby="admin-overview-title">
      <h1 id="admin-overview-title" className="section-title">
        نظرة عامة
      </h1>

      <p className="muted">ملخص الطلبات التي تنتظر إسنادها إلى موظف.</p>

      {!data && !error && (
        <p className="state" role="status">
          جارٍ التحميل…
        </p>
      )}

      {error && (
        <p className="alert" role="alert">
          {data ? 'تعذّر تحديث الملخص، البيانات المعروضة قديمة. ' : ''}
          {formMessage(error)}
        </p>
      )}

      {data && (
        <>
          <div className="stats-grid" aria-label="ملخص الطلبات">
            <article className="stat-card">
              <h2>بانتظار موظف</h2>
              <p>{waiting}</p>
            </article>

            <article className="stat-card">
              <h2>تجاوزت 15 دقيقة</h2>
              <p>{waitingLong}</p>
            </article>
          </div>

          {waitingLong > 0 ? (
            <div className="alert" role="alert">
              <strong>يوجد {waitingLong} طلب مدفوع ينتظر الإسناد منذ أكثر من 15 دقيقة.</strong>

              <ul>
                {delayedBranches.map((branch) => (
                  <li key={branch.id}>
                    {branch.nameAr}: {branch.waitingLong} طلب
                  </li>
                ))}
              </ul>

              <p>
                <Link to="/admin/availability">فتح لوحة حضور الموظفين</Link>
              </p>
            </div>
          ) : (
            <p className="state" role="status">
              لا توجد طلبات تجاوزت مهلة الانتظار المحددة.
            </p>
          )}
        </>
      )}
    </section>
  );
}
