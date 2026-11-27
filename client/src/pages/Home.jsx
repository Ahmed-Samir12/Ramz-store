import { Link } from 'react-router';
import { Icon } from '../components/Icon.jsx';
import { QueryBoundary } from '../components/QueryBoundary.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { categoryStyle } from '../lib/categoryStyle.js';

const countServices = (category) =>
  category.serviceGroups.reduce((total, group) => total + group.services.length, 0);

export function Home() {
  usePageTitle('');
  const query = useApi('/catalog');

  return (
    <div className="wrap">
      <section className="hero">
        <h1>
          احجز خدمتك إلكترونياً
          <br />
          واستلمها من أقرب فرع
        </h1>
        <p>جميع خدماتك في مكان واحد، بدون انتظار وبدون تنقّل.</p>
        <a className="btn btn--gold" href="#categories">
          ابدأ الحجز
        </a>
      </section>

      <h2 id="categories" className="section-title">
        اختر الفئة
      </h2>
      <QueryBoundary query={query}>
        {({ categories }) =>
          categories.length === 0 ? (
            <p className="state">لا توجد خدمات متاحة حالياً.</p>
          ) : (
            <ul className="grid" aria-label="فئات الخدمات">
              {categories.map((category) => {
                const style = categoryStyle(category.slug);
                return (
                  <li key={category.slug} className="card card--link">
                    <span className="card__icon" style={{ background: style.color }}>
                      <Icon name={style.icon} />
                    </span>
                    <h3>
                      <Link to={`/c/${category.slug}`} className="card__link">
                        {category.nameAr}
                      </Link>
                    </h3>
                    <p className="muted">{countServices(category)} خدمة</p>
                  </li>
                );
              })}
            </ul>
          )
        }
      </QueryBoundary>
    </div>
  );
}
