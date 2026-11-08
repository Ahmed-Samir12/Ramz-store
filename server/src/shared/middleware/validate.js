import { ValidationError } from '../errors.js';

// Checks req.body, req.query and req.params with Zod schemas.
//   router.post('/x', validate({ body: mySchema }), controller)
// The cleaned values are placed in req.validated. Use those, not req.body.
// Error details contain field names and rule codes, never the values that were sent.
export function validate(schemas) {
  return (req, res, next) => {
    const issues = [];
    const cleaned = {};

    for (const part of ['body', 'query', 'params']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part]);
      if (result.success) {
        cleaned[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          issues.push({
            location: part,
            path: issue.path.join('.'),
            code: issue.code,
            message: issue.message,
          });
        }
      }
    }

    if (issues.length > 0) return next(new ValidationError(issues));
    req.validated = cleaned;
    next();
  };
}
