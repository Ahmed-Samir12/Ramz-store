import helmet from 'helmet';

// Security headers. The Content Security Policy only allows scripts, styles, fonts and images from
// our own site. When the Moyasar payment form is added (task T3.2), add its addresses here on purpose.
export function securityHeaders(config) {
  const helmetMiddleware = helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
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

  function permissionsPolicy(req, res, next) {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  }

  return [helmetMiddleware, permissionsPolicy];
}

// Answers are not cached by the browser: they may contain personal data.
export function noStore(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  next();
}
