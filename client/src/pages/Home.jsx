import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { HeroArt } from '../components/HeroArt.jsx';
import { Icon } from '../components/Icon.jsx';
import { QueryBoundary } from '../components/QueryBoundary.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { categoryStyle } from '../lib/categoryStyle.js';

const countServices = (category) =>
  category.serviceGroups.reduce((total, group) => total + group.services.length, 0);

const STEPS = [
  {
    title: 'اختر الخدمة',
    text: 'تصفّح الفئات واختر الخدمة المناسبة مع معرفة السعر والمستندات المطلوبة.',
  },
  { title: 'أدخل بياناتك', text: 'عبّئ نموذج الحجز واختر أقرب فرع لك، ثم أكّد الطلب.' },
  { title: 'ادفع إلكترونياً', text: 'ادفع بأمان عبر بوابة ميسّر خلال 30 دقيقة من الحجز.' },
  { title: 'تابع طلبك', text: 'احصل على رقم الطلب وتابع حالته من صفحة التتبع بدون حساب.' },
];

function CategoryCard({ category }) {
  const { icon, tone, tagline } = categoryStyle(category.slug);
  return (
    <li className="card card--link cat">
      <span className={`cat__icon tone-${tone}`}>
        <Icon name={icon} size={26} />
      </span>
      <h3>
        <Link to={`/c/${category.slug}`} className="card__link">
          {category.nameAr}
        </Link>
      </h3>
      {tagline && <p className="muted">{tagline}</p>}
      <p className="cat__count">{countServices(category)} خدمة</p>
    </li>
  );
}

export function Home() {
  usePageTitle('');
  const query = useApi('/catalog');
  const location = useLocation();

  // The header button links to /#categories; the router does not scroll to a hash by itself.
  useEffect(() => {
    if (location.hash === '#categories') document.getElementById('categories')?.scrollIntoView();
  }, [location.key, location.hash]);

  return (
    <div className="wrap">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero__text">
          <h1 id="hero-title">كل خدماتك في مكان واحد</h1>
          <p className="hero__lead">احجز خدماتك بسهولة وسرعة</p>
          <p className="hero__body">
            اختر الخدمة المناسبة، واحجزها عبر الإنترنت، وتابع طلبك حتى تستلمه من الفرع.
          </p>
          <div className="actions">
            <a className="btn" href="#categories">
              ابدأ الحجز
              <Icon name="calendar" size={20} />
            </a>
            <a className="hero__more" href="#categories">
              تعرّف على الخدمات
              <Icon name="chevron" size={18} />
            </a>
          </div>
        </div>
        <HeroArt />
      </section>

      <h2 id="categories" className="section-title">
        اختر الفئة
      </h2>
      <QueryBoundary query={query}>
        {({ categories }) =>
          categories.length === 0 ? (
            <p className="state">لا توجد خدمات متاحة حالياً.</p>
          ) : (
            <ul className="grid cats" aria-label="فئات الخدمات">
              {categories.map((category) => (
                <CategoryCard key={category.slug} category={category} />
              ))}
            </ul>
          )
        }
      </QueryBoundary>

      <section aria-labelledby="how-title">
        <h2 id="how-title" className="section-title">
          كيف يعمل الحجز؟
        </h2>
        <ol className="steps">
          {STEPS.map((step, index) => (
            <li key={step.title} className="card steps__item">
              <span className="steps__num" aria-hidden="true">
                {index + 1}
              </span>
              <h3>{step.title}</h3>
              <p className="muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
