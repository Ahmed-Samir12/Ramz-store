import { useEffect, useRef, useState } from 'react';
import { api } from '../api/http.js';

// ADR-030: payment INTENTS need Moyasar.js >= 2.3.0. The origin must match MOYASAR_CDN in
// server/src/shared/middleware/security-headers.js (the CSP).
const MOYASAR_VERSION = '2.3.0';
const BASE = `https://cdn.moyasar.com/mpf/${MOYASAR_VERSION}`;

// Subresource Integrity: paste "sha384-..." here. Empty = no check (NOT acceptable for production).
//   curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A
// If the browser refuses the file after you set it, the CDN sends no CORS headers: self-host the pinned file
// under client/public/vendor/ and drop the CDN from the CSP instead (stronger: your pipeline controls it).
const SCRIPT_SRI = '';
const STYLE_SRI = '';

export function PaymentForm({ form, publicCode }) {
  const container = useRef(null);
  const paymentId = useRef(null);
  const [state, setState] = useState('loading'); // loading | ready | failed

  useEffect(() => {
    const element = container.current;
    let cancelled = false;

    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = `${BASE}/moyasar.css`;
    if (STYLE_SRI) {
      style.integrity = STYLE_SRI;
      style.crossOrigin = 'anonymous';
    }
    const script = document.createElement('script');
    script.src = `${BASE}/moyasar.js`;
    if (SCRIPT_SRI) {
      script.integrity = SCRIPT_SRI;
      script.crossOrigin = 'anonymous';
    }

    script.onload = () => {
      if (cancelled || !element) return;
      if (!window.Moyasar) {
        setState('failed');
        return;
      }
      try {
        window.Moyasar.init({
          element,
          amount: form.amountHalalas, // display only: the intent locks the real amount, currency and callback
          currency: form.currency,
          description: publicCode,
          publishable_api_key: form.publishableKey,
          callback_url: form.callbackUrl,
          methods: ['creditcard'],
          supported_networks: ['mada', 'visa', 'mastercard'],
          language: 'ar',
          use_payment_intent: true,
          on_initiating: async () => {
            const intent = await api.post('/payments/intent', { publicCode });
            paymentId.current = intent.paymentId;
            return { payment_intent: { id: intent.intentId, client_secret: intent.clientSecret } };
          },
          on_completed: async (payment) => {
            try {
              await api.post('/payments/gateway-id', {
                publicCode,
                paymentId: paymentId.current,
                gatewayPaymentId: payment.id,
              });
            } catch {
              // The return page, the webhook and reconciliation still find it.
            }
          },
        });
        setState('ready');
      } catch {
        setState('failed');
      }
    };
    script.onerror = () => {
      if (!cancelled) setState('failed');
    };

    document.head.append(style, script);
    return () => {
      cancelled = true;
      script.remove();
      style.remove();
      element?.replaceChildren();
    };
  }, [form, publicCode]);

  return (
    <div>
      {state === 'loading' && (
        <p className="state" role="status">
          جارٍ تحميل نموذج الدفع…
        </p>
      )}
      {state === 'failed' && (
        <p className="alert" role="alert">
          تعذّر تحميل نموذج الدفع. تحقق من الاتصال ثم أعد تحميل الصفحة.
        </p>
      )}
      <div ref={container} className="pay-form" dir="ltr" />
    </div>
  );
}
