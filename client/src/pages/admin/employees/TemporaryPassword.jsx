import { useState } from 'react';

// Shows a one-time password the server just generated (ADR-022). It is never stored in the browser and never shown
// again: the admin hands it over in person, and the employee must change it at the first login.
export function TemporaryPassword({ name, password, onDone }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="temp-password" role="alert">
      <p>
        كلمة المرور المؤقتة لـ <strong>{name}</strong>. تظهر مرة واحدة فقط: سلّمها للموظف بنفسك،
        وسيُطلب منه تغييرها عند أول دخول.
      </p>
      <p className="temp-password__value" dir="ltr">
        <code>{password}</code>
      </p>
      <div className="actions">
        <button type="button" className="btn btn--small" onClick={copy}>
          {copied ? 'نُسخت' : 'نسخ'}
        </button>
        <button type="button" className="btn btn--ghost btn--small" onClick={onDone}>
          تم، أخفِها
        </button>
      </div>
    </div>
  );
}
