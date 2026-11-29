import { CheckboxField, Field } from './Field.jsx';
import { toLatinDigits } from '../lib/digits.js';

export function DynamicForm({ fields, values, errors, onChange }) {
  return (
    <div className="dynamic-form">
      {fields.map((field) => {
        const value = values[field.name] ?? '';
        const error = errors[field.name];

        if (field.type === 'checkbox') {
          return (
            <CheckboxField
              key={field.name}
              label={field.label}
              name={field.name}
              checked={Boolean(value)}
              required={field.required}
              error={error}
              onChange={onChange}
            />
          );
        }

        if (field.type === 'select') {
          return (
            <Field
              key={field.name}
              as="select"
              label={field.label}
              name={field.name}
              value={value}
              required={field.required}
              error={error}
              onChange={onChange}
            >
              <option value="">اختر</option>
              {field.options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Field>
          );
        }

        if (field.type === 'number') {
          return (
            <Field
              key={field.name}
              type="text"
              inputMode="numeric"
              dir="ltr"
              autoComplete="off"
              maxLength={10}
              label={field.label}
              name={field.name}
              value={value}
              required={field.required}
              error={error}
              onChange={(name, text) => onChange(name, toLatinDigits(text))}
            />
          );
        }

        if (field.type === 'date') {
          return (
            <Field
              key={field.name}
              type="date"
              label={field.label}
              name={field.name}
              value={value}
              required={field.required}
              error={error}
              onChange={onChange}
            />
          );
        }

        return (
          <Field
            key={field.name}
            type="text"
            label={field.label}
            name={field.name}
            value={value}
            maxLength={field.maxLength}
            required={field.required}
            error={error}
            onChange={onChange}
          />
        );
      })}
    </div>
  );
}
