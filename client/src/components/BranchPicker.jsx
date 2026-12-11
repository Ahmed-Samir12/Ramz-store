import { BranchHours } from './BranchHours.jsx';

// The branch choice: one radio per branch, shown as a card. `value` is the selected branch id as text.
export function BranchPicker({ branches, value, onChange, error }) {
  if (branches.length === 0) {
    return (
      <p className="alert" role="alert">
        لا توجد فروع متاحة للحجز حالياً.
      </p>
    );
  }

  return (
    <>
      <fieldset className="branch-options">
        <legend className="sr-only">الفروع المتاحة</legend>

        {branches.map((branch) => (
          <label className="branch-option" key={branch.id}>
            <input
              type="radio"
              name="branchId"
              value={branch.id}
              checked={value === String(branch.id)}
              onChange={(event) => onChange(event.target.value)}
              required
            />
            <span className="branch-option__content">
              <strong>{branch.nameAr}</strong>
              <span>{branch.addressAr}</span>
              <BranchHours lines={branch.hours} />
            </span>
          </label>
        ))}
      </fieldset>

      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
