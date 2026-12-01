import { useEffect, useRef, useState } from 'react';
import { api } from '../api/http.js';

// Moyasar's form library. Copy the exact version from docs.moyasar.com ("Your first payment" page) and keep the
// server CSP (security-headers.js) in step with its origin. Card data goes straight to Moyasar, never to our server.
const MOYASAR_VERSION = '1.15.0'; // VERIFY against the docs before going live
const BASE = `https://cdn.moyasar.com/mpf/${MOYASAR_VERSION}`;

export function PaymentForm({ form, publicCode, paymentId }) {
  const container = useRef(null);
  const [state, setState] = useState('loading'); // loading | ready | failed

  useEffect(() => {
    const element = container.current;
    let cancelled = false;

    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = `${BASE}/moyasar.css`;
    const script = document.createElement('script');
    script.src = `${BASE}/moyasar.js`;

    script.onload = () => {
      if (cancelled || !window.Moyasar || !element) return;
      window.Moyasar.init({
        element,
        amount: form.amountHalalas, // halalas, from the server
        currency: form.currency,
        description: form.description,
        publishable_api_key: form.publishableKey,
        callback_url: form.callbackUrl,
        metadata: form.metadata,
        methods: ['creditcard'],
        supported_networks: ['mada', 'visa', 'mastercard'],
        language: 'ar',
        // Tell our server which gateway payment this is BEFORE the 3-D Secure redirect, so reconciliation can find
        // it even if the customer never comes back. It must never block the payment.
        on_completed: async (payment) => {
          try {
            await api.post('/payments/gateway-id', {
              publicCode,
              paymentId,
              gatewayPaymentId: payment.id,
            });
          } catch {
            // The return page, the webhook and reconciliation still find it.
          }
        },
      });
      setState('ready');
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
  }, [form, publicCode, paymentId]);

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
