import { useId } from 'react';
import { formatDateTime } from '../lib/format.js';
import { Icon } from './Icon.jsx';

// Said to screen readers after each step name, because the colour and the icon are not enough on their own.
const STATE_TEXT = {
  done: 'مكتملة',
  current: 'الحالية',
  upcoming: 'قادمة',
  problem: 'تحتاج متابعة',
  stopped: 'متوقفة',
};

const MARK_ICON = { done: 'check', problem: 'alert', stopped: 'close' };

// The progress of a ticket (steps from lib/ticketStatus.js `ticketTimeline`). Presentation only.
export function TicketTimeline({ steps }) {
  const titleId = useId();

  return (
    <section aria-labelledby={titleId}>
      <h3 id={titleId} className="timeline__title">
        مراحل الطلب
      </h3>
      <ol className="timeline">
        {steps.map((step) => (
          <li
            key={step.key}
            className={`timeline__item is-${step.state}`}
            aria-current={step.state === 'current' ? 'step' : undefined}
          >
            <span className="timeline__mark" aria-hidden="true">
              {MARK_ICON[step.state] && <Icon name={MARK_ICON[step.state]} size={16} />}
            </span>
            <div>
              <p className="timeline__label">
                {step.label}
                <span className="sr-only"> ({STATE_TEXT[step.state]})</span>
              </p>
              {step.time && (
                <time className="timeline__time" dateTime={step.time}>
                  {formatDateTime(step.time)}
                </time>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
