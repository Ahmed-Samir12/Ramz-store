import { Field } from './Field.jsx';

export function DynamicForm({ fields, values, errors, onChange }) {
  return (
    <div className="dynamic-form">
      {fields.map((field) => {
        const value = values[field.name] ?? '';
        const error = errors[field.name];

        if (field.type === 'checkbox') {
          return (
            <div className="field field--checkbox" key={field.name}>
              <label>
                <input
                  type="checkbox"
                  name={field.name}
                  checked={Boolean(value)}
                  required={field.required}
                  aria-invalid={error ? 'true' : undefined}
                  onChange={(event) => onChange(field.name, event.target.checked)}
                />
                <span>{field.label}</span>
              </label>

              {error && (
                <p className="field__error" role="alert">
                  {error}
                </p>
              )}
            </div>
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
              type="number"
              step="1"
              min={field.min}
              max={field.max}
              label={field.label}
              name={field.name}
              value={value}
              required={field.required}
              error={error}
              onChange={onChange}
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
