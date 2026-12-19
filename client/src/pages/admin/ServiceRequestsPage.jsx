import { useState } from 'react';
import { Link } from 'react-router';
import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import { PeriodSelect } from '../../components/dashboard/PeriodSelect.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formMessage } from '../../lib/apiErrors.js';
import { formatDateTime } from '../../lib/format.js';
import { REQUEST_STATUS } from '../../lib/serviceRequests.js';

const TABS = [
  { key: 'PENDING', label: 'جديدة' },
  { key: 'IN_REVIEW', label: 'قيد المراجعة' },
  { key: 'SERVICE_CREATED', label: 'أُنشئت الخدمة' },
  { key: 'REJECTED', label: 'مرفوضة' },
  { key: 'ALL', label: 'الكل' },
];

function listPath(status, categoryId) {
  const params = new URLSearchParams();
  if (status !== 'ALL') params.set('status', status);
  if (categoryId) params.set('categoryId', categoryId);
  const query = params.toString();
  return `/admin/service-requests${query ? `?${query}` : ''}`;
}

// "طلبات الخدمات الجديدة" (ADR-066): customers who did not find a service ask for it from a category page. The list has
// no customer name or phone; the detail page shows them (every view is audited on the server).
export function ServiceRequestsPage() {
  usePageTitle('طلبات الخدمات الجديدة');
  const [status, setStatus] = useState('PENDING');
  const [categoryId, setCategoryId] = useState('');
  const { data, error, loading } = useApi(listPath(status, categoryId));
  const categoriesQuery = useApi('/admin/categories');

  const counts = data?.counts;
  const tabs = TABS.map((tab) =>
    counts && tab.key !== 'ALL' ? { ...tab, label: `${tab.label} (${counts[tab.key]})` } : tab,
  );
  const requests = data?.requests ?? [];

  return (
    <>
      <DashboardHeader
        title="طلبات الخدمات الجديدة"
        subtitle="خدمات طلبها العملاء ولم يجدوها في الموقع. راجع الطلب، ثم أنشئ الخدمة بسعرها ونموذجها، وأبلغ العميل عبر واتساب."
      >
        <PeriodSelect label="حالة الطلبات" options={tabs} value={status} onChange={setStatus} />
      </DashboardHeader>

      <div className="field dash-filter">
        <label htmlFor="request-category-filter">التصنيف</label>
        <select
          id="request-category-filter"
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
        >
          <option value="">كل التصنيفات</option>
          {(categoriesQuery.data?.categories ?? []).map((category) => (
            <option key={category.id} value={category.id}>
              {category.nameAr}
            </option>
          ))}
        </select>
      </div>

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

      {data && requests.length === 0 && (
        <div className="dash-empty dash-panel">
          <p>لا توجد طلبات في هذه القائمة.</p>
        </div>
      )}

      {requests.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">طلبات الخدمات</caption>
            <thead>
              <tr>
                <th scope="col">رقم الطلب</th>
                <th scope="col">الخدمة المطلوبة</th>
                <th scope="col">التصنيف</th>
                <th scope="col">تاريخ الإرسال</th>
                <th scope="col">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={`/admin/service-requests/${r.id}`} dir="ltr">
                      {r.reference}
                    </Link>
                  </td>
                  <td>{r.requestedName}</td>
                  <td>{r.categoryName}</td>
                  <td>{formatDateTime(r.createdAt)}</td>
                  <td>
                    {REQUEST_STATUS[r.status] ?? r.status}
                    {r.status === 'SERVICE_CREATED' && !r.notifiedAt && ' · لم يُبلَّغ العميل'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
