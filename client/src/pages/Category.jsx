import { Link, useParams } from 'react-router';
import { QueryBoundary } from '../components/QueryBoundary.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { formatPrice } from '../lib/format.js';

// /c/:slug : the services of one category, grouped.
export function Category() {
  const { slug } = useParams();
  const query = useApi(`/categories/${encodeURIComponent(slug)}`);
  usePageTitle(query.data?.category.nameAr ?? '');

  return (
    <div className="wrap">
      <QueryBoundary query={query}>
        {({ category }) => (
          <>
            <nav className="crumbs" aria-label="مسار التصفح">
              <Link to="/">الرئيسية</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{category.nameAr}</span>
            </nav>
            <h1>{category.nameAr}</h1>

            {category.serviceGroups.length === 0 && (
              <p className="state">لا توجد خدمات في هذه الفئة حالياً.</p>
            )}
            {category.serviceGroups.map((group) => (
              <section key={group.slug} aria-labelledby={`group-${group.slug}`}>
                <h2 id={`group-${group.slug}`} className="section-title">
                  {group.nameAr}
                </h2>
                <ul className="list">
                  {group.services.map((service) => (
                    <li key={service.slug} className="list__item">
                      <Link to={`/s/${service.slug}`} className="list__title">
                        {service.nameAr}
                      </Link>
                      <span className="price">{formatPrice(service)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
