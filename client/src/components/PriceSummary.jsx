import { formatPrice, formatSar } from '../lib/format.js';

// The price block of the booking form. `estimate` comes from lib/pricing.js and is null while the quantity is not
// valid yet. It is only a preview: the server calculates the real total when the booking is confirmed.
export function PriceSummary({ service, estimate }) {
  const perUnit = service.pricingModel === 'PER_UNIT';

  return (
    <section className="price-summary" aria-labelledby="price-summary-title">
      <h2 id="price-summary-title" className="section-title">
        ملخص السعر
      </h2>
      <dl className="track-facts">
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
