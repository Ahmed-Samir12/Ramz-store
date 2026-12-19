import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Breadcrumbs } from '../components/Breadcrumbs.jsx';
import { Icon } from '../components/Icon.jsx';
import { ServiceRequestForm } from '../components/ServiceRequestForm.jsx';
import { QueryBoundary } from '../components/QueryBoundary.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { categoryStyle } from '../lib/categoryStyle.js';
import { formatPrice } from '../lib/format.js';
import { matchesSearch } from '../lib/searchText.js';

// The search box is only worth its space when the list is long.
const SEARCH_MIN_SERVICES = 6;

function ServiceCard({ service, tone }) {
  return (
    <li className="card card--link svc">
      <h3 className="svc__name">
        <Link to={`/s/${service.slug}`} className="card__link">
          {service.nameAr}
        </Link>
      </h3>
      <div className="svc__foot">
        <span className="price">{formatPrice(service)}</span>
        <span className={`svc__go tone-${tone}`} aria-hidden="true">
          <Icon name="arrow" size={18} />
        </span>
      </div>
    </li>
  );
}

// The custom-request button, ONCE at the end of the category page (ADR-066). Always there, also when the search matches
// nothing or the category is empty: that is when the customer needs it most.
function RequestAnotherService({ category }) {
  const [open, setOpen] = useState(false);
  const panelId = 'service-request-panel';
  return (
    <div className="svc-request-block">
      <button
        type="button"
        className="btn btn--ghost svc-request-cta"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="plus" size={18} />
        <span>خدمة أخرى / لم تجد الخدمة المطلوبة؟</span>
      </button>
      <div id={panelId} hidden={!open}>
        {open && (
          <ServiceRequestForm
            categorySlug={category.slug}
            categoryName={category.nameAr}
            onClose={() => setOpen(false)}
          />
        )}
      </div>
    </div>
  );
}

function Banner({ category, count }) {
  const { icon, tagline } = categoryStyle(category.slug);
  return (
    <header className="banner">
      <span className="banner__icon" aria-hidden="true">
        <Icon name={icon} size={30} />
      </span>
      <div>
        <h1>{category.nameAr}</h1>
        <p>{tagline ? `${tagline} · ${count} خدمة` : `${count} خدمة`}</p>
      </div>
    </header>
  );
}

function CategoryServices({ category }) {
  const [search, setSearch] = useState('');
  const { tone } = categoryStyle(category.slug);
  const total = category.serviceGroups.reduce((sum, group) => sum + group.services.length, 0);

  const groups = category.serviceGroups
    .map((group) => ({
      ...group,
      services: group.services.filter((service) => matchesSearch(service.nameAr, search)),
    }))
    .filter((group) => group.services.length > 0);

  return (
    <>
      <Breadcrumbs items={[{ label: 'الرئيسية', to: '/' }, { label: category.nameAr }]} />
      <Banner category={category} count={total} />

      {total === 0 && <p className="state">لا توجد خدمات في هذه الفئة حالياً.</p>}

      {total >= SEARCH_MIN_SERVICES && (
        <div className="field search">
          <label htmlFor="service-search">ابحث عن خدمة</label>
          <input
            id="service-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            autoComplete="off"
          />
        </div>
      )}

      {total > 0 && groups.length === 0 && (
        <p className="state" role="status">
          لا توجد خدمات تطابق بحثك.
        </p>
      )}

      {groups.map((group) => (
        <section key={group.slug} aria-labelledby={`group-${group.slug}`}>
          <h2 id={`group-${group.slug}`} className="section-title">
            {group.nameAr}
          </h2>
          <ul className="grid svcs">
            {group.services.map((service) => (
              <ServiceCard key={service.slug} service={service} tone={tone} />
            ))}
          </ul>
        </section>
      ))}

      <RequestAnotherService key={category.slug} category={category} />
    </>
  );
}

// /c/:slug : the services of one category, grouped.
export function Category() {
  const { slug } = useParams();
  const query = useApi(`/categories/${encodeURIComponent(slug)}`);
  usePageTitle(
    query.data?.category.nameAr ?? '',
    query.data
      ? `خدمات ${query.data.category.nameAr}: احجز الخدمة عبر الإنترنت وتابع طلبك.`
      : undefined,
  );

  return (
    <div className="wrap">
      <QueryBoundary query={query}>
        {({ category }) => <CategoryServices category={category} />}
      </QueryBoundary>
    </div>
  );
}
