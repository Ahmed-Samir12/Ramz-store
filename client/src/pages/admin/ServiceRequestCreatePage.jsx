import { Link, useParams } from 'react-router';
import { QueryBoundary } from '../../components/QueryBoundary.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { isOpenRequest, slugSuggestion } from '../../lib/serviceRequests.js';
import { ServiceForm } from './ServiceEditor.jsx';

// /admin/service-requests/:id/create-service (ADR-066). The SAME service editor as the catalog (price models, price
// rules, the visual booking-form builder), pre-filled from the customer's request. Saving posts to the request's own
// route: the server creates the service and links the request in one transaction, and the service is published
// (active) in the chosen group at once. Only groups that are visible on the site can be chosen.
function CreateFromRequest({ request, groups }) {
  if (!isOpenRequest(request.status)) {
    return (
      <p className="alert" role="alert">
        هذا الطلب مغلق (أُنشئت منه خدمة أو رُفض).{' '}
        <Link to={`/admin/service-requests/${request.id}`}>عودة للطلب</Link>
      </p>
    );
  }
  const visible = groups.filter((group) => group.active && group.category.active);
  const groupVisible = visible.some((group) => group.id === request.groupId);
  return (
    <>
      <p className="muted">
        طلب العميل: <strong>{request.requestedName}</strong> (
        <bdi dir="ltr">{request.reference}</bdi>). عدّل الاسم والوصف إن لزم، وحدّد السعر ونموذج
        الحجز. ستظهر الخدمة في الموقع فور الحفظ.
      </p>
      {!groupVisible && (
        <p className="alert" role="status">
          مجموعة الطلب الأصلية موقوفة حالياً. اختر مجموعة ظاهرة في الموقع.
        </p>
      )}
      <ServiceForm
        groups={visible}
        initial={{
          serviceGroupId: groupVisible ? String(request.groupId) : '',
          nameAr: request.requestedName,
          descriptionAr: request.anonymized ? '' : request.description,
          slug: slugSuggestion(request.requestedName),
        }}
        createPath={`/admin/service-requests/${request.id}/create-service`}
        backTo={`/admin/service-requests/${request.id}`}
        submitLabel="إنشاء الخدمة ونشرها"
      />
    </>
  );
}

export function ServiceRequestCreatePage() {
  const { id } = useParams();
  usePageTitle('إنشاء خدمة من طلب عميل');
  const requestQuery = useApi(`/admin/service-requests/${encodeURIComponent(id)}`);
  const groupsQuery = useApi('/admin/service-groups');
  return (
    <>
      <h2 className="section-title">إنشاء خدمة من طلب عميل</h2>
      <QueryBoundary query={requestQuery}>
        {({ request }) => (
          <QueryBoundary query={groupsQuery}>
            {({ groups }) => <CreateFromRequest request={request} groups={groups} />}
          </QueryBoundary>
        )}
      </QueryBoundary>
    </>
  );
}
