import { Link, useParams } from 'react-router';
import { QueryBoundary } from '../../components/QueryBoundary.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { isOpenRequest, slugSuggestion } from '../../lib/serviceRequests.js';
import { ServiceForm } from './ServiceEditor.jsx';

// /admin/service-requests/:id/create-service (ADR-066). The SAME service editor as the catalog (price models, price
// rules, the visual booking-form builder), pre-filled from the customer's request. Saving posts to the request's own
// route: the server creates the service and links the request in one transaction, and the service is published
// (active) in the chosen group at once. The customer only named a category, so the admin picks the group: the visible
// groups of that category come first, and a single one is already chosen.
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
  const inCategory = visible.filter((group) => group.categoryId === request.categoryId);
  const others = visible.filter((group) => group.categoryId !== request.categoryId);
  return (
    <>
      <p className="muted">
        طلب العميل: <strong>{request.requestedName}</strong> في «{request.categoryName}» (
        <bdi dir="ltr">{request.reference}</bdi>). اختر المجموعة، وعدّل الاسم والوصف إن لزم، وحدّد
        السعر ونموذج الحجز. ستظهر الخدمة في الموقع فور الحفظ.
      </p>
      {inCategory.length === 0 && (
        <p className="alert" role="status">
          لا توجد مجموعة ظاهرة في تصنيف الطلب حالياً. اختر مجموعة ظاهرة في الموقع.
        </p>
      )}
      <ServiceForm
        groups={[...inCategory, ...others]}
        initial={{
          serviceGroupId: inCategory.length === 1 ? String(inCategory[0].id) : '',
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
