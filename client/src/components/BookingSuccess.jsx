import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { CopyCode } from './CopyCode.jsx';
import { TicketSummary } from './TicketSummary.jsx';

// Shown after the server created the ticket. `ticket` is the server's own answer.
export function BookingSuccess({ ticket }) {
  const card = useRef(null);
  const heading = useRef(null);

  // The form was replaced by this card, but the page stays scrolled to where the button was. Bring the card to the
  // top (smoothly, below the sticky header) and move focus to the heading so screen readers read the result.
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'start' });
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section ref={card} className="booking-success" aria-labelledby="booking-success-title">
      <p className="booking-success__mark" aria-hidden="true">
        ✓
      </p>

      <h1 id="booking-success-title" ref={heading} tabIndex={-1}>
        تم استلام طلبك بنجاح
      </h1>

      <p>احتفظ برقم الطلب للرجوع إليه:</p>

      <CopyCode code={ticket.publicCode} />

      <TicketSummary ticket={ticket} />

      <p className="muted">
        أكمل الدفع خلال 30 دقيقة وإلا يُلغى الطلب تلقائياً. لمعرفة حالة طلبك لاحقاً، استخدم رقم
        الطلب مع رقم جوالك.
      </p>

      <div className="actions booking-success__actions">
        {/* A full page load on purpose: the payment page has its own CSP (ADR-027). */}
        <Link to={`/pay/${ticket.publicCode}`} reloadDocument className="btn">
          ادفع الآن
        </Link>
        <Link to="/track" className="btn btn--ghost">
          تتبع طلبك
        </Link>
      </div>
    </section>
  );
}
