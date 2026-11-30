import { formatPrice, formatSar } from '../lib/format.js';

// The order summary of the booking form: service, chosen branch and price. `estimate` comes from
// lib/pricing.js and is null while the quantity is not valid yet. It is only a preview: the server
// calculates the real total when the booking is confirmed.
export function PriceSummary({ service, estimate, branchName }) {
  const perUnit = service.pricingModel === 'PER_UNIT';

  return (
    <section className="price-summary" aria-labelledby="price-summary-title">
      <h2 id="price-summary-title" className="section-title">
        ملخص الطلب
      </h2>
      <dl className="track-facts">
        <div>
          <dt>الخدمة</dt>
          <dd>{service.nameAr}</dd>
        </div>
        <div>
          <dt>الفرع</dt>
          <dd>{branchName || '—'}</dd>
        </div>
        <div>
          <dt>{perUnit ? 'سعر الوحدة' : 'السعر'}</dt>
          <dd>{formatPrice(service)}</dd>
        </div>
        {perUnit && (
          <div>
            <dt>الكمية</dt>
            <dd>{estimate ? estimate.quantity : '—'}</dd>
          </div>
        )}
        <div>
          <dt>الإجمالي</dt>
          <dd aria-live="polite">{estimate ? formatSar(estimate.totalHalalas) : '—'}</dd>
        </div>
      </dl>
      <p className="muted">يتم احتساب المبلغ النهائي عند تأكيد الطلب.</p>
    </section>
  );
}
