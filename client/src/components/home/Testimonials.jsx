import { Link } from 'react-router';
import { Icon } from '../Icon.jsx';

// "ماذا يقول عملاؤنا؟" (T8.8, ADR-058). Shows approved reviews of completed tickets (GET /reviews); with none, an honest
// empty state instead of invented quotes. Stars are decorative; the rating is also given as text for screen readers.
// `preview`: the items are invented samples for local development; a banner says so.
export function Testimonials({ items, preview = false }) {
  return (
    <section id="reviews" className="home-section" aria-labelledby="testimonials-title">
      <div className="home-section__head">
        <h2 id="testimonials-title" className="section-title">
          ماذا يقول عملاؤنا؟
        </h2>
        <Link to="/review" className="btn btn--ghost btn--small">
          <Icon name="quote" size={18} />
          شاركنا رأيك
        </Link>
      </div>
      {preview && (
        <p className="testimonials-preview" role="note">
          معاينة التطوير: آراء تجريبية لا تظهر في الموقع المنشور.
        </p>
      )}
      {items.length === 0 ? (
        <div className="testimonials-empty">
          <span className="testimonials-empty__icon" aria-hidden="true">
            <Icon name="quote" size={26} />
          </span>
          <p className="testimonials-empty__title">لا توجد آراء منشورة بعد</p>
          <p className="muted">
            اكتمل طلبك؟ كن أول من يشاركنا رأيه. ننشر آراء عملائنا كما وصلتنا بعد موافقتهم على نشرها.
          </p>
        </div>
      ) : (
        <ul className="testimonials" aria-label="آراء العملاء">
          {items.map((item) => (
            <li key={item.id} className="testimonial">
              <Icon name="quote" size={24} className="testimonial__mark" />
              {item.rating ? (
                <p className="testimonial__rating">
                  <span aria-hidden="true">
                    {'★'.repeat(item.rating)}
                    {'☆'.repeat(5 - item.rating)}
                  </span>
                  <span className="sr-only">التقييم {item.rating} من 5</span>
                </p>
              ) : null}
              <blockquote className="testimonial__text">{item.text}</blockquote>
              <p className="testimonial__by">
                <strong>{item.name}</strong>
                {item.service && <span className="muted">{item.service}</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
