// The data model of the visual form builder (ADR-024). Pure functions: no React, no network. The admin edits a list
// of FIELD STATES; only when saving does `toFormSchema` turn them into the JSON the API already accepts
// ({ fields: [...] }). Nothing here is a security boundary: the server validates the same rules again and its
// answer is the one that counts. These checks only save the admin a round trip.
//
// A field state looks like:
//   { key, name, saved, type, label, required, maxLength, min, max, options }
//   key    React identity, never sent.        name   the internal identifier, set once, never edited.
//   saved  true when the field came from the server: its type is locked.
//   maxLength, min, max are the TEXT the admin typed ('' = not set); options is an array of strings.

export const FIELD_TYPES = ['text', 'number', 'select', 'date', 'checkbox'];

// Mirror of server/src/shared/form-schema.js. If the server limits change, change them here too.
export const QUANTITY_FIELD = 'quantity';
export const MAX_FIELDS = 20;
export const MAX_JSON_LENGTH = 8000;
export const TEXT_MAX_LENGTH = 300;
export const BOUND_LIMIT = 1_000_000;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 20;
const NAME = /^[a-z][a-z0-9_]{0,30}$/;
const INTEGER_TEXT = /^-?\d{1,7}$/;

// ---- names ---------------------------------------------------------------------------------------

// A new internal name: "f" + 6 random base-36 characters, for example "fk3x9a2". It matches the server's rule, is
// not the reserved word `quantity`, and cannot clash with a name already in the form. It comes from the browser's
// cryptographic generator (never Math.random) and is created ONCE: editing a label, moving or saving never changes
// it, because tickets will store customer answers under this name (T2.5).
export function newFieldName(
  existingNames,
  fill = (bytes) => globalThis.crypto.getRandomValues(bytes),
) {
  const taken = new Set(existingNames);
  for (;;) {
    const bytes = fill(new Uint8Array(6));
    const name = `f${Array.from(bytes, (byte) => (byte % 36).toString(36)).join('')}`;
    if (!taken.has(name) && name !== QUANTITY_FIELD) return name;
  }
}

let keyCounter = 0;
const nextKey = () => `field-${(keyCounter += 1)}`;

// ---- creating and converting ---------------------------------------------------------------------

export function createField(type, existingNames, fill) {
  return {
    key: nextKey(),
    name: newFieldName(existingNames, fill),
    saved: false,
    type,
    label: '',
    required: false,
    maxLength: '',
    min: '',
    max: '',
    options: type === 'select' ? ['', ''] : [],
  };
}

// The locked field of a PER_UNIT service. Its name is fixed, and `min` is 1: the number of units is at least one.
// `max` stays empty (= the system limit); the server refuses a maximum that makes price x maximum too large.
export function createQuantityField() {
  return {
    ...createField('number', []),
    name: QUANTITY_FIELD,
    label: 'العدد',
    required: true,
    min: '1',
  };
}

export const isQuantityField = (field) => field.name === QUANTITY_FIELD;

// The field the admin may not rename, retype, make optional or delete: `quantity` while the price is per unit.
export const isLocked = (field, pricingModel) =>
  isQuantityField(field) && pricingModel === 'PER_UNIT';

const COMMON = ['name', 'label', 'type', 'required'];
const KEYS_BY_TYPE = {
  text: [...COMMON, 'maxLength'],
  number: [...COMMON, 'min', 'max'],
  select: [...COMMON, 'options'],
  date: COMMON,
  checkbox: COMMON,
};

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// Can the builder show this saved schema without losing anything? The server's strict schema only ever stored
// shapes like these, but an old or hand-edited row might not match. Such a schema is NOT converted on a best-effort
// basis (a silently dropped key would change what customers see): the editor shows it read-only instead.
export function isBuilderCompatible(formSchema) {
  if (!isPlainObject(formSchema)) return false;
  if (Object.keys(formSchema).join() !== 'fields' || !Array.isArray(formSchema.fields))
    return false;
  if (formSchema.fields.length > MAX_FIELDS) return false;
  const names = new Set();
  return formSchema.fields.every((field) => {
    if (!isPlainObject(field) || !FIELD_TYPES.includes(field.type)) return false;
    const allowed = KEYS_BY_TYPE[field.type];
    if (!Object.keys(field).every((key) => allowed.includes(key))) return false;
    // `maxLength` is the only optional key; the rest must all be present.
    if (!allowed.every((key) => key === 'maxLength' || key in field)) return false;
    if (typeof field.name !== 'string' || !NAME.test(field.name) || names.has(field.name))
      return false;
    names.add(field.name);
    if (typeof field.label !== 'string' || typeof field.required !== 'boolean') return false;
    if (field.type === 'text' && 'maxLength' in field && !Number.isInteger(field.maxLength))
      return false;
    if (field.type === 'number' && !(Number.isInteger(field.min) && Number.isInteger(field.max)))
      return false;
    if (field.type === 'select') {
      return Array.isArray(field.options) && field.options.every((o) => typeof o === 'string');
    }
    return true;
  });
}

// Saved schema -> field states. Call `isBuilderCompatible` first.
export function fromFormSchema(formSchema) {
  return formSchema.fields.map((field) => ({
    key: nextKey(),
    name: field.name,
    saved: true,
    type: field.type,
    label: field.label,
    required: field.required,
    maxLength: field.type === 'text' ? String(field.maxLength ?? TEXT_MAX_LENGTH) : '',
    min: field.type === 'number' ? String(field.min) : '',
    max: field.type === 'number' ? String(field.max) : '',
    options: field.type === 'select' ? [...field.options] : [],
  }));
}

// Field states -> the JSON of the API. Only the keys of each type are written (the server is strict), and the
// numbers are always explicit: an empty text limit means 300, an empty number bound means the system limit.
export function toFormSchema(fields) {
  return {
    fields: fields.map((field) => {
      const base = {
        name: field.name,
        label: field.label.trim(),
        type: field.type,
        required: field.required,
      };
      switch (field.type) {
        case 'text':
          return {
            ...base,
            maxLength: field.maxLength === '' ? TEXT_MAX_LENGTH : Number(field.maxLength),
          };
        case 'number':
          return {
            ...base,
            min: field.min === '' ? -BOUND_LIMIT : Number(field.min),
            max: field.max === '' ? BOUND_LIMIT : Number(field.max),
          };
        case 'select':
          return {
            ...base,
            options: field.options.map((option) => option.trim()).filter((option) => option !== ''),
          };
        default:
          return base;
      }
    }),
  };
}

export const formSize = (fields) => JSON.stringify(toFormSchema(fields)).length;

// ---- editing the list ----------------------------------------------------------------------------

// Moves one field up (-1) or down (+1). The order is the order the customer sees; names are not touched.
export function moveField(fields, index, step) {
  const target = index + step;
  if (target < 0 || target >= fields.length) return fields;
  const copy = [...fields];
  [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
}

// Keeps the form in line with the price model: PER_UNIT always has its locked quantity field (first in the
// list); any other model has none, because `quantity` is reserved for per-unit prices (quantity is always 1).
// Returns the new list and whether a quantity field was added or removed, so the screen can tell the admin.
export function syncQuantityField(fields, pricingModel) {
  const has = fields.some(isQuantityField);
  if (pricingModel === 'PER_UNIT' && !has) {
    return { fields: [createQuantityField(), ...fields], added: true, removed: false };
  }
  if (pricingModel !== 'PER_UNIT' && has) {
    return {
      fields: fields.filter((field) => !isQuantityField(field)),
      added: false,
      removed: true,
    };
  }
  return { fields, added: false, removed: false };
}

// ---- checks before saving (usability only) -------------------------------------------------------

const MESSAGES = {
  label: 'اكتب عنوان الحقل',
  labelLong: 'العنوان أطول من 80 حرفاً',
  maxLength: 'اكتب رقماً صحيحاً بين 1 و 300',
  bound: 'اكتب رقماً صحيحاً (بدون كسور)',
  boundRange: 'الحد الأدنى أكبر من الأقصى',
  quantityMin: 'أقل عدد للوحدات هو 1',
  options: 'أضف خيارين على الأقل',
  optionsMany: 'الحد الأقصى 20 خياراً',
  optionDuplicate: 'يوجد خيار مكرر',
  optionLong: 'الخيار أطول من 60 حرفاً',
  reserved: 'الاسم "quantity" محجوز للسعر حسب الوحدة. احذف هذا الحقل.',
};

const isBound = (text) => INTEGER_TEXT.test(text) && Math.abs(Number(text)) <= BOUND_LIMIT;

// { [field.key]: { label?, maxLength?, min?, max?, options? } }: one message per control, in Arabic.
export function checkFields(fields, pricingModel) {
  const errors = {};
  for (const field of fields) {
    const found = {};
    const label = field.label.trim();
    if (label === '') found.label = MESSAGES.label;
    else if (label.length > 80) found.label = MESSAGES.labelLong;

    if (isQuantityField(field) && pricingModel !== 'PER_UNIT') found.label = MESSAGES.reserved;

    if (field.type === 'text' && field.maxLength !== '') {
      const value = Number(field.maxLength);
      if (!INTEGER_TEXT.test(field.maxLength) || value < 1 || value > TEXT_MAX_LENGTH) {
        found.maxLength = MESSAGES.maxLength;
      }
    }

    if (field.type === 'number') {
      if (field.min !== '' && !isBound(field.min)) found.min = MESSAGES.bound;
      if (field.max !== '' && !isBound(field.max)) found.max = MESSAGES.bound;
      if (!found.min && !found.max) {
        const min = field.min === '' ? -BOUND_LIMIT : Number(field.min);
        const max = field.max === '' ? BOUND_LIMIT : Number(field.max);
        if (min > max) found.min = MESSAGES.boundRange;
        if (isQuantityField(field) && pricingModel === 'PER_UNIT' && min < 1) {
          found.min = MESSAGES.quantityMin;
        }
      }
    }

    if (field.type === 'select') {
      const options = field.options
        .map((option) => option.trim())
        .filter((option) => option !== '');
      if (options.length < MIN_OPTIONS) found.options = MESSAGES.options;
      else if (options.length > MAX_OPTIONS) found.options = MESSAGES.optionsMany;
      else if (new Set(options).size !== options.length) found.options = MESSAGES.optionDuplicate;
      else if (options.some((option) => option.length > 60)) found.options = MESSAGES.optionLong;
    }

    if (Object.keys(found).length > 0) errors[field.key] = found;
  }
  return errors;
}

// What the server said about the form: [{ path: 'formSchema.fields.1.label', text }]. The index in the path is the
// position in the list that was sent, which is the list on screen, so each message goes to its own field. Anything
// that is not about one field (a missing quantity field, a form that is too large) goes to `general`.
export function groupFormIssues(issues, fields) {
  const byKey = {};
  const general = [];
  for (const { path, text } of issues) {
    const match = /^formSchema\.fields\.(\d+)/.exec(path);
    const field = match ? fields[Number(match[1])] : undefined;
    if (field) (byKey[field.key] ??= []).push(text);
    else general.push(text);
  }
  return { byKey, general };
}
