import { formatPrice, formatSar } from '../lib/format.js';

// What the customer ordered, from the ticket the server just created (the server's own numbers, not a client
// calculation): service, branch, and unit price x quantity = total for per-unit services.
export function TicketSummary({ ticket }) {
  if (typeof ticket.totalHalalas !== 'number') return null;
  const perUnit = ticket.pricingModel === 'PER_UNIT';

  return (
    <dl className="track-facts booking-success__facts">
      <div>
        <dt>الخدمة</dt>
        <dd>{ticket.serviceName}</dd>
      </div>
      <div>
        <dt>الفرع</dt>
        <dd>{ticket.branchName}</dd>
      </div>
      {perUnit && (
        <>
          <div>
            <dt>سعر الوحدة</dt>
            <dd>
              {formatPrice({
                priceHalalas: ticket.unitPriceHalalas,
                priceUnitLabel: ticket.priceUnitLabel,
              })}
            </dd>
          </div>
          <div>
            <dt>الكمية</dt>
            <dd>{ticket.quantity}</dd>
          </div>
        </>
      )}
      <div>
        <dt>الإجمالي</dt>
        <dd>{formatSar(ticket.totalHalalas)}</dd>
      </div>
    </dl>
  );
}
