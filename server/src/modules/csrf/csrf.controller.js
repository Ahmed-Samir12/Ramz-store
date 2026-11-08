import { generateCsrfToken } from '../../shared/middleware/csrf.js';

// Gives the React app its CSRF token. The app keeps it in memory and sends it back
// in the X-CSRF-Token header on every POST, PUT, PATCH and DELETE.
export function getCsrfToken(req, res) {
  req.session.csrfBound = true; // saves the session, so the token stays valid for this visitor
  res.json({ csrfToken: generateCsrfToken(req, res) });
}
