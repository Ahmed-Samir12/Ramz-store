import { usePageTitle } from '../../hooks/usePageTitle.js';
import { usePolling } from '../../hooks/usePolling.js';
import { formMessage } from '../../lib/apiErrors.js';
import { formatAgo, PRESENCE_STATUS, presenceInfo } from '../../lib/availability.js';

const POLL_MS = 15_000;

function Branch({ branch }) {
  return (
    <section aria-labelledby={`branch-${branch.id}`}>
      <h3 id={`branch-${branch.id}`} className="section-title">
        {branch.nameAr}
      </h3>

      {branch.waitingLong > 0 && (
        <p className="alert" role="alert">
          {branch.waitingLong} طلب مدفوع بانتظار موظف منذ أكثر من 15 دقيقة.
        </p>
      )}

      <p className="muted">
        بانتظار موظف: {branch.waiting}
        {' · '}
        {Object.entries(PRESENCE_STATUS)
          .map(([status, info]) => `${info.label}: ${branch.counts[status]}`)
          .join(' · ')}
      </p>

      {branch.employees.length === 0 ? (
        <p className="state">لا يوجد موظفون في هذا الفرع.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">موظفو {branch.nameAr}</caption>
            <thead>
              <tr>
                <th scope="col">الموظف</th>
                <th scope="col">الحالة</th>
                <th scope="col">الطلبات المفتوحة</th>
                <th scope="col">آخر ظهور</th>
              </tr>
            </thead>
            <tbody>
              {branch.employees.map((employee) => {
                const info = presenceInfo(employee.status);
                return (
                  <tr key={employee.id}>
                    <td>{employee.fullName}</td>
                    <td>
                      <span className={`presence presence--${info.tone}`}>{info.label}</span>
                    </td>
                    <td>
                      {employee.openTickets} / {employee.capacity}
                    </td>
                    <td>{formatAgo(employee.lastSeenAgoSeconds)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function AvailabilityPage() {
  usePageTitle('حضور الموظفين');
  const { data, error } = usePolling('/admin/availability', POLL_MS);

  return (
    <section aria-labelledby="availability-title">
      <h2 id="availability-title" className="section-title">
        حضور الموظفين
      </h2>
      <p className="muted">تتحدث هذه الصفحة تلقائياً كل 15 ثانية.</p>

      {!data && !error && (
        <p className="state" role="status">
          جارٍ التحميل…
        </p>
      )}
      {error && (
        <p className="alert" role="alert">
          {data ? 'تعذّر التحديث، البيانات المعروضة قديمة. ' : ''}
          {formMessage(error)}
        </p>
      )}
      {data?.branches.map((branch) => (
        <Branch key={branch.id} branch={branch} />
      ))}
    </section>
  );
}
