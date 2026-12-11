import { useId } from 'react';
import { Icon } from '../Icon.jsx';

// A styled NATIVE <select> for dashboard filters (ADR-062). Native on purpose: keyboard, screen readers and the phone's
// own picker work with no extra code; only the closed control is restyled (the open list is the browser's).
// `options`: [{ value, label }]. Values are strings (a <select> only carries strings).
export function SelectField({
  label,
  value,
  options,
  onChange,
  icon = 'calendar',
  disabled = false,
}) {
  const id = useId();
  return (
    <div className="select-field">
      <label htmlFor={id} className="select-field__label">
        {label}
      </label>
      <span className="select-field__control">
        <Icon name={icon} size={18} className="select-field__icon" />
        <select
          id={id}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon name="chevron" size={16} className="select-field__chevron" />
      </span>
    </div>
  );
}
