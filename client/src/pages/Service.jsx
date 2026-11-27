import { Link, useParams } from 'react-router';
import { QueryBoundary } from '../components/QueryBoundary.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { formatPrice } from '../lib/format.js';

// /s/:slug : one service. Every text below comes from the database and is shown as plain text:
// React escapes it, and we never use dangerouslySetInnerHTML (ESLint forbids it).
export function Service() {
  const { slug } = useParams();
  const query = useApi(`/services/${encodeURIComponent(slug)}`);
  usePageTitle(query.data?.service.nameAr ?? '');

  return (
    <div className="wrap">
      <QueryBoundary query={query}>
        {({ service }) => (
          <>
            <nav className="crumbs" aria-label="مسار التصفح">
              <Link to="/">الرئيسية</Link>
              <span aria-hidden="true">/</span>
              <Link to={`/c/${service.category.slug}`}>{service.category.nameAr}</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{service.nameAr}</span>
            </nav>

            <article className="service">
              <p className="muted">{service.groupNameAr}</p>
              <h1>{service.nameAr}</h1>
              <p className="service__description">{service.descriptionAr}</p>

              <p className="price price--large">{formatPrice(service)}</p>

              {service.requiredDocsAr.length > 0 && (
                <section aria-labelledby="docs-title">
                  <h2 id="docs-title" className="section-title">
                    المستندات المطلوبة
                  </h2>
                  <ul className="docs">
                    {service.requiredDocsAr.map((doc) => (
                      <li key={doc}>{doc}</li>
                    ))}
                  </ul>
                </section>
              )}

              <Link to={`/s/${service.slug}/book`} className="btn btn--gold">
                احجز الخدمة
              </Link>
            </article>

            {/* The chat assistant (T6.4) mounts here. */}
            <div id="chat-widget" />
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
