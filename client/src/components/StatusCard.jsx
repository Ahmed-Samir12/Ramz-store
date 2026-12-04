import { formMessage } from '../lib/apiErrors.js';
import { presenceInfo } from '../lib/availability.js';

// The employee's own status and the break toggle. Presentation only: the status comes from the server.
export function StatusCard({ presence, busy, error, onChange }) {
  if (!presence) {
    return error ? (
      <p className="alert" role="alert">
        {formMessage(error)}
      </p>
    ) : (
      <p className="state" role="status">
        جارٍ التحميل…
      </p>
    );
  }

  const info = presenceInfo(presence.status);
  const away = presence.pref === 'AWAY';

  return (
    <section className="card presence-card" aria-labelledby="presence-title">
      <h2 id="presence-title">حالتي</h2>
      <p>
        <span className={`presence presence--${info.tone}`}>{info.label}</span>
      </p>
      <p className="muted">
        الطلبات المفتوحة: {presence.openTickets} من {presence.capacity}
      </p>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() => onChange(away ? 'AVAILABLE' : 'AWAY')}
      >
        {away ? 'العودة للعمل' : 'بدء استراحة'}
      </button>
      {error && (
        <p className="alert" role="alert">
          {formMessage(error)}
        </p>
      )}
    </section>
  );
}
