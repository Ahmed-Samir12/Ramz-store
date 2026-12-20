import { Link, useParams } from 'react-router';
import { Breadcrumbs } from '../components/Breadcrumbs.jsx';
import { Icon } from '../components/Icon.jsx';
import { QueryBoundary } from '../components/QueryBoundary.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { categoryStyle } from '../lib/categoryStyle.js';
import { formatSar } from '../lib/format.js';

// The price and the way into the booking. A service without a usable price cannot be booked (the server refuses
// it too), so no button is shown for it.
function PriceCard({ service }) {
  const bookable = Number.isSafeInteger(service.priceHalalas) && service.priceHalalas > 0;

  return (
    <aside className="price-card" aria-labelledby="price-title">
      <h2 id="price-title" className="price-card__label">
        السعر
      </h2>
      {bookable ? (
        <>
          <p className="price-card__amount">{formatSar(service.priceHalalas)}</p>
          {service.priceUnitLabel && <p className="muted">{service.priceUnitLabel}</p>}
          <Link to={`/s/${service.slug}/book`} className="btn">
            احجز الخدمة
          </Link>
        </>
      ) : (
        <p className="muted">هذه الخدمة غير متاحة للحجز حالياً.</p>
      )}
    </aside>
  );
}

// What to prepare (ADR-067). Information only: there is no upload here, and the note says so.
function RequiredDocuments({ docs }) {
  return (
    <section className="card" aria-labelledby="docs-title">
      <h2 id="docs-title">المستندات المطلوبة</h2>
      <ul className="checklist">
        {docs.map((doc) => (
          <li key={doc}>
            <span className="checklist__mark" aria-hidden="true">
              <Icon name="check" size={16} />
            </span>
            <span>{doc}</span>
          </li>
        ))}
      </ul>
      <p className="muted">
        القائمة إرشادية وقد تختلف حسب حالتك ومتطلبات الجهة الرسمية. لا نطلب رفع أي مستندات أو كلمات
        مرور أو رموز تحقق عبر الموقع.
      </p>
    </section>
  );
}

// Every text below comes from the database and is shown as plain text: React escapes it, and we never use
// dangerouslySetInnerHTML (ESLint forbids it).
function ServiceDetails({ service }) {
  const { icon, tone } = categoryStyle(service.category.slug);

  return (
    <>
      <Breadcrumbs
        items={[
          { label: 'الرئيسية', to: '/' },
          { label: service.category.nameAr, to: `/c/${service.category.slug}` },
          { label: service.nameAr },
        ]}
      />

      <header className="svc-head">
        <span className={`svc-head__icon tone-${tone}`} aria-hidden="true">
          <Icon name={icon} size={30} />
        </span>
        <div>
          <h1>{service.nameAr}</h1>
          <p className="muted">
            {service.category.nameAr} · {service.groupNameAr}
          </p>
        </div>
      </header>

      <div className="svc-layout">
        <div className="svc-main">
          <section className="card" aria-labelledby="about-title">
            <h2 id="about-title">تفاصيل الخدمة</h2>
            <p className="service__description">{service.descriptionAr}</p>
          </section>

          {service.requiredDocsAr?.length > 0 && (
            <RequiredDocuments docs={service.requiredDocsAr} />
          )}
        </div>

        <PriceCard service={service} />
      </div>
    </>
  );
}

// /s/:slug : one service.
export function Service() {
  const { slug } = useParams();
  const query = useApi(`/services/${encodeURIComponent(slug)}`);
  usePageTitle(query.data?.service.nameAr ?? '', query.data?.service.descriptionAr);

  return (
    <div className="wrap">
      <QueryBoundary query={query}>
        {({ service }) => <ServiceDetails service={service} />}
      </QueryBoundary>
    </div>
  );
}
