// Business rules that tie a service's price model to its booking form (ADR-024). Pure functions: no database, no
// Express. The service calls them inside the create/update transaction and throws a ValidationError when they
// return issues. Issue `message` values are stable keys; the admin screen turns them into Arabic sentences.
//
// The rules:
//   PER_UNIT          the form has exactly one field named `quantity`: a number, required, with min >= 1. The
//                     customer's answer becomes tickets.quantity, and the total is unit price x quantity.
//   FIXED / MONTHLY   quantity is always 1, so the name `quantity` is reserved and a form may not use it.
//   price x max       for PER_UNIT, unit price x the largest allowed quantity must fit the 32-bit integer column
//                     of the ticket total (a clear 400 now, not a database overflow later).
//   same name, same type
//                     a field that exists in the stored form keeps its type when the form is saved again.
//                     What the server CANNOT see is a rename: "f1 became f2" looks like "f1 removed, f2 added".
//                     Ticket snapshots (T2.5) are what keep old tickets readable.
import { QUANTITY_FIELD } from '../../shared/form-schema.js';
import { totalHalalas } from '../../shared/money.js';

const issue = (path, message) => ({ location: 'body', path, code: 'custom', message });

// The stored form comes from the database (a JSON object). Be tolerant of an old or odd value.
const fieldsOf = (formSchema) => (Array.isArray(formSchema?.fields) ? formSchema.fields : []);

// `service` is the EFFECTIVE state: { pricingModel, priceHalalas, formSchema }.
export function quantityIssues({ pricingModel, priceHalalas, formSchema }) {
  const fields = fieldsOf(formSchema);
  const at = fields.findIndex((field) => field?.name === QUANTITY_FIELD);

  if (pricingModel !== 'PER_UNIT') {
    return at === -1 ? [] : [issue(`formSchema.fields.${at}.name`, 'quantity_field_not_allowed')];
  }

  if (at === -1) return [issue('formSchema', 'quantity_field_required')];
  const field = fields[at];
  const base = `formSchema.fields.${at}`;
  const issues = [];
  if (field.type !== 'number') issues.push(issue(`${base}.type`, 'quantity_field_invalid'));
  if (field.required !== true) issues.push(issue(`${base}.required`, 'quantity_field_invalid'));
  if (!(field.min >= 1)) issues.push(issue(`${base}.min`, 'quantity_field_invalid'));
  if (issues.length > 0) return issues;

  // Largest possible total, checked with integers only. A missing price (an old row) is skipped.
  if (Number.isInteger(priceHalalas) && totalHalalas(priceHalalas, field.max) === null) {
    issues.push(issue(`${base}.max`, 'total_exceeds_limit'));
  }
  return issues;
}

// A name that is in both forms must have the same type. `before` is the stored form, `after` the submitted one.
export function typeChangeIssues(before, after) {
  const typeByName = new Map(fieldsOf(before).map((field) => [field?.name, field?.type]));
  return fieldsOf(after).flatMap((field, index) =>
    typeByName.has(field.name) && typeByName.get(field.name) !== field.type
      ? [issue(`formSchema.fields.${index}.type`, 'field_type_changed')]
      : [],
  );
}

// On UPDATE the rules use the stored row merged with the request, but only run when the request touches the
// price model, the price or the form. A rename, a reorder or an on/off switch on an old row is never blocked
// by rules it did not change (ADR-024).
export function updateServiceIssues(current, data) {
  const touchesRules =
    data.pricingModel !== undefined ||
    data.priceHalalas !== undefined ||
    data.formSchema !== undefined;
  if (!touchesRules) return [];

  const issues = [];
  if (data.formSchema !== undefined) {
    issues.push(...typeChangeIssues(current.formSchema, data.formSchema));
  }
  issues.push(
    ...quantityIssues({
      pricingModel: data.pricingModel ?? current.pricingModel,
      priceHalalas: data.priceHalalas ?? current.priceHalalas,
      formSchema: data.formSchema ?? current.formSchema,
    }),
  );
  return issues;
}
