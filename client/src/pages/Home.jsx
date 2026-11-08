import { Icon } from '../components/Icon.jsx';
import { usePageTitle } from '../hooks/usePageTitle.js';

// Placeholder categories that match the approved mockup.
// Task T2.1 replaces them with data from GET /api/catalog.
const CATEGORIES = [
  { slug: 'student', title: 'الخدمات الطلابية', icon: 'cap', color: '#4b3fa8' },
  { slug: 'individual', title: 'خدمات الأفراد', icon: 'user', color: '#1f6b4a' },
  { slug: 'institution', title: 'خدمات المؤسسات', icon: 'building', color: '#1d2a6b' },
  { slug: 'company', title: 'خدمات الشركات', icon: 'briefcase', color: '#a8741a' },
];

export function Home() {
  usePageTitle('');
  return (
    <div className="wrap">
      <section className="hero">
        <h1>
          احجز خدمتك إلكترونياً
          <br />
          واستلمها من أقرب فرع
        </h1>
        <p>جميع خدماتك في مكان واحد، بدون انتظار وبدون تنقّل.</p>
        <button type="button" className="btn btn--gold" disabled>
          ابدأ الحجز (قريباً)
        </button>
      </section>

      <h2 className="section-title">اختر الفئة</h2>
      <ul className="grid" aria-label="فئات الخدمات">
        {CATEGORIES.map((category) => (
          <li key={category.slug} className="card">
            <span className="card__icon" style={{ background: category.color }}>
              <Icon name={category.icon} />
            </span>
            <h3>{category.title}</h3>
          </li>
        ))}
      </ul>
    </div>
  );
}
