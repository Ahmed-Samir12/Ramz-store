import { Link } from 'react-router';
import { ActiveButton } from '../../components/ActiveButton.jsx';
import { QueryBoundary } from '../../components/QueryBoundary.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formatPrice } from '../../lib/format.js';

export function ServicesPage() {
  usePageTitle('الخدمات');
  const query = useApi('/admin/services');

  return (
    <section aria-labelledby="services-title">
      <div className="actions">
        <h2 id="services-title" className="section-title">
          الخدمات
        </h2>
        <Link to="/admin/services/new" className="btn btn--small">
          إضافة خدمة
        </Link>
      </div>
      <QueryBoundary query={query}>
        {({ services }) =>
          services.length === 0 ? (
            <p className="state">لا توجد خدمات بعد.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">الخدمات</caption>
                <thead>
                  <tr>
                    <th scope="col">الخدمة</th>
                    <th scope="col">التصنيف / المجموعة</th>
                    <th scope="col">السعر</th>
                    <th scope="col">الحالة</th>
                    <th scope="col">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {services.map((service) => (
                    <tr key={service.id}>
                      <td>{service.nameAr}</td>
                      <td>
                        {service.serviceGroup.category.nameAr} / {service.serviceGroup.nameAr}
                      </td>
                      <td>{formatPrice(service)}</td>
                      <td>
                        <span className={service.active ? 'badge' : 'badge badge--off'}>
                          {service.active ? 'نشط' : 'موقوف'}
                        </span>
                      </td>
                      <td>
                        <div className="actions">
                          <Link
                            to={`/admin/services/${service.id}`}
                            className="btn btn--ghost btn--small"
                          >
                            تعديل
                          </Link>
                          <ActiveButton
                            row={service}
                            path={`/admin/services/${service.id}`}
                            onDone={query.reload}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </QueryBoundary>
    </section>
  );
}
