import { Field } from '../../components/Field.jsx';
import { MAX_OPTIONS, QUANTITY_FIELD } from '../../lib/formBuilder.js';

// One field of the form being built. It edits only what the admin may change; the internal name is never shown
// as an input (it is set once, when the field is added, and tickets will store answers under it).

export const TYPE_LABELS = {
  text: 'نص',
  number: 'رقم',
  select: 'قائمة اختيار',
  date: 'تاريخ',
  checkbox: 'خانة اختيار',
};

export function FieldEditor({
  field,
  index,
  total,
  locked,
  errors = {},
  serverErrors = [],
  onChange,
  onMove,
  onRemove,
}) {
  const n = index + 1;
  const set = (patch) => onChange(field.key, patch);
  const setOption = (at, value) =>
    set({ options: field.options.map((option, i) => (i === at ? value : option)) });

  return (
    <fieldset className="builder__field">
      <legend>
        الحقل {n}: {TYPE_LABELS[field.type]}
        {locked && ' (يُضاف تلقائياً للسعر حسب الوحدة)'}
      </legend>

      <Field
        label={`عنوان الحقل ${n}`}
        name="label"
        value={field.label}
        onChange={(_name, value) => set({ label: value })}
        error={errors.label}
      />

      {!field.saved && !locked ? (
        <Field
          label={`نوع الحقل ${n}`}
          name="type"
          as="select"
          value={field.type}
          onChange={(_name, value) => set({ type: value })}
        >
          {Object.entries(TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Field>
      ) : (
        <p className="field__hint">
          {locked
            ? `هذا الحقل ثابت: اسمه ${QUANTITY_FIELD} وهو إلزامي وأقل قيمة له 1.`
            : 'لا يمكن تغيير نوع حقل محفوظ. احذفه وأضف حقلاً جديداً.'}
        </p>
      )}

      <div className="field check">
        <input
          id={`required-${field.key}`}
          type="checkbox"
          checked={field.required}
          disabled={locked}
          onChange={(event) => set({ required: event.target.checked })}
        />
        <label htmlFor={`required-${field.key}`}>
          {field.type === 'checkbox' ? `يجب تحديد الخانة (الحقل ${n})` : `حقل إلزامي (الحقل ${n})`}
        </label>
      </div>

      {field.type === 'text' && (
        <Field
          label={`أقصى عدد حروف للحقل ${n}`}
          name="maxLength"
          inputMode="numeric"
          dir="ltr"
          hint="اتركه فارغاً ليكون 300"
          value={field.maxLength}
          onChange={(_name, value) => set({ maxLength: value })}
          error={errors.maxLength}
        />
      )}

      {field.type === 'number' && (
        <div className="builder__row">
          <Field
            label={`الحد الأدنى للحقل ${n}`}
            name="min"
            inputMode="numeric"
            dir="ltr"
            hint={locked ? undefined : 'أرقام صحيحة. اتركه فارغاً بلا حد'}
            value={field.min}
            disabled={locked}
            onChange={(_name, value) => set({ min: value })}
            error={errors.min}
          />
          <Field
            label={`الحد الأقصى للحقل ${n}`}
            name="max"
            inputMode="numeric"
            dir="ltr"
            hint="اتركه فارغاً بلا حد"
            value={field.max}
            onChange={(_name, value) => set({ max: value })}
            error={errors.max}
          />
        </div>
      )}

      {field.type === 'select' && (
        <div className="field">
          <span id={`options-${field.key}`} className="builder__subtitle">
            الخيارات (خياران على الأقل)
          </span>
          {field.options.map((option, at) => (
            <div className="builder__row" key={`${field.key}-${at}`}>
              <input
                aria-label={`الخيار ${at + 1} للحقل ${n}`}
                value={option}
                onChange={(event) => setOption(at, event.target.value)}
              />
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label={`حذف الخيار ${at + 1} من الحقل ${n}`}
                onClick={() => set({ options: field.options.filter((_o, i) => i !== at) })}
              >
                حذف
              </button>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="btn btn--ghost btn--small"
              disabled={field.options.length >= MAX_OPTIONS}
              aria-label={`إضافة خيار إلى الحقل ${n}`}
              onClick={() => set({ options: [...field.options, ''] })}
            >
              إضافة خيار
            </button>
          </div>
          {errors.options && (
            <p className="field__error" role="alert">
              {errors.options}
            </p>
          )}
        </div>
      )}

      {serverErrors.map((text) => (
        <p className="field__error" role="alert" key={text}>
          {text}
        </p>
      ))}

      <div className="actions builder__tools">
        <button
          type="button"
          className="btn btn--ghost btn--small"
          disabled={index === 0}
          aria-label={`نقل الحقل ${n} إلى الأعلى`}
          onClick={() => onMove(index, -1)}
        >
          ↑ أعلى
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          disabled={index === total - 1}
          aria-label={`نقل الحقل ${n} إلى الأسفل`}
          onClick={() => onMove(index, 1)}
        >
          ↓ أسفل
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          disabled={locked}
          aria-label={`حذف الحقل ${n}`}
          onClick={() => onRemove(field.key)}
        >
          حذف الحقل
        </button>
      </div>
    </fieldset>
  );
}
