// A small segmented control (a group of toggle buttons). `options` is [{ key, label }]; the chosen one has
// aria-pressed="true". Used for the reporting period and the chart granularity.
export function PeriodSelect({ label, options, value, onChange, disabled = false }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          className="segmented__option"
          aria-pressed={option.key === value}
          disabled={disabled}
          onClick={() => onChange(option.key)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
