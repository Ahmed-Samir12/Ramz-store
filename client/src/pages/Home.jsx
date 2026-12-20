import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { HeroArt } from '../components/HeroArt.jsx';
import { Testimonials } from '../components/home/Testimonials.jsx';
import { Icon } from '../components/Icon.jsx';
import { QueryBoundary } from '../components/QueryBoundary.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { categoryStyle } from '../lib/categoryStyle.js';
import { SAMPLE_TESTIMONIALS } from '../lib/testimonials.sample.js';

// Local design preview only: with no approved reviews, `npm run dev` shows invented samples (marked as such) so the
// cards can be judged. MODE is 'production' in the build (the sample data is dropped there) and 'test' in Vitest.
// Homepage sections the header can jump to (a fixed list: the hash is never used as a selector as-is).
const SECTION_IDS = ['categories', 'about', 'reviews'];

const IS_DEV_SERVER = import.meta.env.MODE === 'development';

// 'من نحن' (T8.8): what the company does, in the owner's words. Facts only: no founding year, licence, award or
// number of customers is stated, because none was given to us.
const ABOUT_POINTS = [
  {
    icon: 'user',
    title: 'للأفراد والطلاب',
    text: 'نساعدك في إنجاز خدماتك الإلكترونية بسهولة ووضوح.',
  },
  {
    icon: 'building',
    title: 'للمؤسسات والشركات',
    text: 'خدمات احترافية تنظّم معاملاتكم وتوفر وقت فريقكم.',
  },
  { icon: 'check', title: 'كل شيء إلكترونياً', text: 'الطلب والمتابعة والدفع في مكان واحد.' },
];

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
  // Approved reviews (ADR-058). While loading or on error the section simply shows no cards.
  const reviewsQuery = useApi('/reviews');
  const reviews = reviewsQuery.data?.reviews ?? [];
  const devPreview = IS_DEV_SERVER && Boolean(reviewsQuery.data) && reviews.length === 0;
  const location = useLocation();

  // The header links to /#categories, /#about and /#reviews; the router does not scroll to a hash by itself.
  // Wait until the services and reviews have loaded: they sit above the sections and would push them down after
  // the scroll.
  const settled = !query.loading && !reviewsQuery.loading;
  useEffect(() => {
    if (!settled) return;
    const id = SECTION_IDS.find((name) => location.hash === `#${name}`);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, [location.key, location.hash, settled]);

  return (
    <div className="wrap home">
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

      <section className="home-block" aria-labelledby="categories">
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
      </section>

      <div className="home-divider" aria-hidden="true" />

      <section className="home-block" aria-labelledby="how-title">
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

      <div className="home-divider" aria-hidden="true" />

      <section id="about" className="home-section about" aria-labelledby="about-title">
        <div className="about__text">
          <h2 id="about-title" className="section-title">
            من نحن
          </h2>
          <p className="about__lead">
            شركة الرمز للخدمات الرقمية والتعقيب، نسعى إلى تسهيل إنجاز الخدمات الإلكترونية للأفراد
            والطلاب والمؤسسات والشركات، من خلال تقديم خدمات احترافية وتنظيم عملية الطلب والمتابعة
            والدفع إلكترونياً، بما يوفر الوقت والجهد ويمنح عملاءنا تجربة أكثر سهولة ووضوحاً.
          </p>
        </div>
        <ul className="about__points" aria-label="ما نقدمه">
          {ABOUT_POINTS.map((point) => (
            <li key={point.title} className="about__point">
              <span className="about__icon" aria-hidden="true">
                <Icon name={point.icon} size={22} />
              </span>
              <div>
                <h3>{point.title}</h3>
                <p className="muted">{point.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="home-divider" aria-hidden="true" />

      <Testimonials items={devPreview ? SAMPLE_TESTIMONIALS : reviews} preview={devPreview} />

      <section className="home-cta" aria-labelledby="cta-title">
        <div>
          <h2 id="cta-title">جاهز لإنجاز خدمتك؟</h2>
          <p>اختر الخدمة واحجزها الآن، وتابع طلبك حتى يكتمل.</p>
        </div>
        <div className="home-cta__actions">
          <a className="btn btn--light" href="#categories">
            اختر خدمتك
            <Icon name="calendar" size={20} />
          </a>
          <Link className="btn btn--outline-light" to="/track">
            تتبع طلبك
          </Link>
        </div>
      </section>
    </div>
  );
}
