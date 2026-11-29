import { useId } from 'react';

// A checkbox with its label and error wired together for screen readers.
export function CheckboxField({ label, name, checked, onChange, error, ...rest }) {
  const id = useId();
  const errorId = `${id}-error`;

  return (
    <div className="field field--checkbox">
      <label htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          name={name}
          checked={checked}
          onChange={(event) => onChange(name, event.target.checked)}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? errorId : undefined}
          {...rest}
        />
        <span>{label}</span>
      </label>
      {error && (
        <p id={errorId} className="field__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

// A labelled form control with its hint and error, wired for screen readers.
//   <Field label="الاسم" name="nameAr" value={v.nameAr} onChange={setValue} error={errors.nameAr} />
// `as` can be 'input' (default), 'textarea' or 'select' (pass the <option>s as children).
// `onChange(name, value)` receives the field name and the new text.
export function Field({
  label,
  name,
  value,
  onChange,
  error,
  hint,
  as: Control = 'input',
  ...rest
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ');

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Control
        id={id}
        name={name}
        value={value}
        onChange={(event) => onChange(name, event.target.value)}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy || undefined}
        {...rest}
      />
      {hint && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="field__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
