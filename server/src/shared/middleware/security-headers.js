import helmet from 'helmet';

// Content Security Policy. Every page gets the strict policy, except the payment pages (/pay/...), which also allow
// exactly Moyasar's form library and API (ADR-027). The browser keeps the policy of the FIRST page load of the React
// app, so links into /pay must load a full page (<Link reloadDocument>), never a client-side navigation.
// Check a real browser's console on /pay after any Moyasar upgrade: their form may need more origins.
const MOYASAR_CDN = 'https://cdn.moyasar.com';
const MOYASAR_API = 'https://api.moyasar.com';

// Only the pay page itself: /pay/<code>. The return page /pay/<code>/return never shows a card form.
const PAYMENT_PAGE = /^\/pay\/RZ-[2-9A-HJKMNP-Z]{8}\/?$/i;

function helmetFor(config, extra = {}) {
  const add = (name) => extra[name] ?? [];
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", ...add('script')],
        styleSrc: ["'self'", ...add('style')],
        imgSrc: ["'self'", 'data:', ...add('img')],
        fontSrc: ["'self'", ...add('font')],
        connectSrc: ["'self'", ...add('connect')],
        frameSrc: add('frame').length ? add('frame') : ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'", ...add('form')],
        frameAncestors: ["'none'"],
        ...(config.isProduction ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    // HSTS only in production: on http://localhost it would force https and break development.
    strictTransportSecurity: config.isProduction
      ? { maxAge: 31_536_000, includeSubDomains: true }
      : false,
  });
}

export function securityHeaders(config) {
  const strict = helmetFor(config);
  const payment = helmetFor(config, {
    script: [MOYASAR_CDN],
    style: [MOYASAR_CDN],
    img: [MOYASAR_CDN],
    font: [MOYASAR_CDN],
    connect: [MOYASAR_API],
    form: [MOYASAR_API],
  });

  function contentPolicy(req, res, next) {
    return (PAYMENT_PAGE.test(req.path) ? payment : strict)(req, res, next);
  }

  function permissionsPolicy(req, res, next) {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  }

  return [contentPolicy, permissionsPolicy];
}

// Answers are not cached by the browser: they may contain personal data.
export function noStore(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  next();
}
