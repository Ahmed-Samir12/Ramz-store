import { Icon } from '../Icon.jsx';

// "ماذا يقول عملاؤنا؟" (T8.8). Shows real reviews only (lib/testimonials.js); with none, an honest empty state instead
// of invented quotes. A rating is shown only when the customer gave one, as text plus stars (the stars are decorative).
export function Testimonials({ items }) {
  return (
    <section className="home-section" aria-labelledby="testimonials-title">
      <div className="home-section__head">
        <h2 id="testimonials-title" className="section-title">
          ماذا يقول عملاؤنا؟
        </h2>
      </div>
      {items.length === 0 ? (
        <div className="testimonials-empty">
          <span className="testimonials-empty__icon" aria-hidden="true">
            <Icon name="quote" size={26} />
          </span>
          <p className="testimonials-empty__title">لا توجد آراء منشورة بعد</p>
          <p className="muted">
            سننشر هنا آراء عملائنا الحقيقية كما وصلتنا، وبعد موافقتهم على نشرها.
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
