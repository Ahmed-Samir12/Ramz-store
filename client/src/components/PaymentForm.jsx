import { useEffect, useRef, useState } from 'react';
import { api } from '../api/http.js';

// ADR-030: payment INTENTS need Moyasar.js >= 2.3.0. ADR-052: the form is the npm package (exact version in
// client/package.json), bundled by Vite and served from our own origin like the rest of the app. No CDN: the CSP allows
// no outside script, and an upgrade is a reviewed pull request (Dependabot), not a file a third party can change.
// It is loaded only on the pay page (a separate chunk), so no other page carries 290 kB of payment code.
// Check a real browser's console on /pay after any upgrade: a new version may need more origins in the CSP.
const loadMoyasar = () =>
  Promise.all([
    import('moyasar-payment-form'),
    import('moyasar-payment-form/dist/moyasar.css'),
  ]).then(([mod]) => mod.default ?? mod);

export function PaymentForm({ form, publicCode }) {
  const container = useRef(null);
  const paymentId = useRef(null);
  const [state, setState] = useState('loading'); // loading | ready | failed

  useEffect(() => {
    const element = container.current;
    let cancelled = false;

    loadMoyasar().then(
      (Moyasar) => {
        if (cancelled || !element) return;
        if (typeof Moyasar?.init !== 'function') {
          setState('failed');
          return;
        }
        try {
          Moyasar.init({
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
              return {
                payment_intent: { id: intent.intentId, client_secret: intent.clientSecret },
              };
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
      },
      () => {
        if (!cancelled) setState('failed');
      },
    );

    return () => {
      cancelled = true;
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
