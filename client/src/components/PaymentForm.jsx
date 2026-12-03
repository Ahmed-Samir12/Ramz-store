import { useEffect, useRef, useState } from 'react';
import { api } from '../api/http.js';

// ADR-030: payment INTENTS need Moyasar.js >= 2.3.0.
// VERIFY BEFORE GOING LIVE: copy the exact script and stylesheet URLs from docs.moyasar.com ("Basic integration",
// intents section). I did not invent them: if the path is wrong the form shows the "could not load" message.
// The origin must match MOYASAR_CDN in server/src/shared/middleware/security-headers.js (the CSP).
const MOYASAR_VERSION = '2.3.0';
const BASE = `https://cdn.moyasar.com/mpf/${MOYASAR_VERSION}`;

export function PaymentForm({ form, publicCode }) {
  const container = useRef(null);
  const paymentId = useRef(null); // our payment id, returned with the intent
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
        amount: form.amountHalalas, // display only: the intent locks the real amount, currency and callback
        currency: form.currency,
        description: publicCode,
        publishable_api_key: form.publishableKey,
        callback_url: form.callbackUrl,
        methods: ['creditcard'],
        supported_networks: ['mada', 'visa', 'mastercard'],
        language: 'ar',
        use_payment_intent: true,
        // Runs when the customer presses pay: the intent is created NOW (it expires 1 hour after creation).
        on_initiating: async () => {
          const intent = await api.post('/payments/intent', { publicCode });
          paymentId.current = intent.paymentId;
          return {
            payment_intent: { id: intent.intentId, client_secret: intent.clientSecret },
          };
        },
        // Tell our server which gateway payment this is BEFORE the 3-D Secure redirect, so reconciliation can find
        // it even if the customer never comes back. It must never block the payment.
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
