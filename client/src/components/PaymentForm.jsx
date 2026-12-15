import { useEffect, useRef, useState } from 'react';
import { api } from '../api/http.js';
import { formMessage } from '../lib/apiErrors.js';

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

// ADR-064: the methods this page knows how to configure. The SERVER decides which of them are on (form.methods); this
// list only drops anything unexpected. Moyasar's form draws the real Apple Pay button (Safari on Apple devices only),
// the STC Pay mobile + OTP step and the card fields (mada, Visa, Mastercard): there is no selector of our own.
export const KNOWN_METHODS = ['creditcard', 'applepay', 'stcpay'];

// Moyasar's own endpoint for Apple Pay merchant validation (the hostname must be registered in its dashboard).
const APPLE_PAY_VALIDATE_URL = 'https://api.moyasar.com/v1/applepay/initiate';

export function enabledMethods(form) {
  return (form.methods ?? ['creditcard']).filter(
    (method) => KNOWN_METHODS.includes(method) && (method !== 'applepay' || form.applePay?.label),
  );
}

export function PaymentForm({ form, publicCode }) {
  const container = useRef(null);
  const paymentId = useRef(null);
  const initiating = useRef(false); // one intent request at a time (a double tap must not use two attempts)
  const [state, setState] = useState('loading'); // loading | ready | failed
  const [problem, setProblem] = useState(null); // the server refused to start a payment (Arabic message)

  useEffect(() => {
    const element = container.current;
    let cancelled = false;
    const methods = enabledMethods(form);

    loadMoyasar().then(
      (Moyasar) => {
        if (cancelled || !element) return;
        if (typeof Moyasar?.init !== 'function' || methods.length === 0) {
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
            methods,
            // mada is a card NETWORK of the creditcard method (and of Apple Pay cards), never a method of its own.
            supported_networks: form.supportedNetworks ?? ['mada', 'visa', 'mastercard'],
            ...(methods.includes('applepay')
              ? {
                  apple_pay: {
                    country: form.applePay.country,
                    label: form.applePay.label,
                    validate_merchant_url: APPLE_PAY_VALIDATE_URL,
                    supported_countries: ['SA'],
                  },
                }
              : {}),
            language: 'ar',
            use_payment_intent: true,
            // Every method (card, Apple Pay, STC Pay) asks for a NEW server-made intent here. Returning false stops
            // the form without charging anything; the customer sees our Arabic message instead of a gateway error.
            on_initiating: async () => {
              if (initiating.current) return false;
              initiating.current = true;
              setProblem(null);
              try {
                const intent = await api.post('/payments/intent', { publicCode });
                paymentId.current = intent.paymentId;
                return {
                  payment_intent: { id: intent.intentId, client_secret: intent.clientSecret },
                };
              } catch (error) {
                setProblem(formMessage(error));
                return false;
              } finally {
                initiating.current = false;
              }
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
      {problem && (
        <p className="alert" role="alert">
          {problem}
        </p>
      )}
      <div ref={container} className="pay-form" dir="ltr" />
    </div>
  );
}
