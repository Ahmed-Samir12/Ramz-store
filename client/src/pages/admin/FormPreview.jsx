// A read-only picture of the form the customer will see, drawn from the fields being edited in the builder.
// It must never crash on a half-finished field (a blank label, a number that is not a number yet), so every value
// is checked. All text is rendered as text; nothing is ever interpreted as HTML.
// When the customer booking form (T2.3) exists, this is where it should be reused instead of a second drawing.
import { toFormSchema } from '../../lib/formBuilder.js';

function PreviewControl({ field, id }) {
  switch (field.type) {
    case 'text':
      return (
        <input
          id={id}
          type="text"
          disabled
          maxLength={Number.isInteger(field.maxLength) ? field.maxLength : undefined}
        />
      );
    case 'number':
      return (
        <input
          id={id}
          type="number"
          disabled
          min={Number.isFinite(field.min) ? field.min : undefined}
          max={Number.isFinite(field.max) ? field.max : undefined}
        />
      );
    case 'date':
      return <input id={id} type="date" disabled />;
    case 'select':
      return (
        <select id={id} disabled>
          <option>اختر…</option>
          {field.options.map((option, index) => (
            <option key={`${index}-${option}`}>{option}</option>
          ))}
        </select>
      );
    default:
      return null;
  }
}

export function FormPreview({ fields }) {
  const shown = toFormSchema(fields).fields;

  return (
    <aside className="preview" aria-label="معاينة النموذج">
      <p className="preview__note">معاينة لما سيراه العميل (للقراءة فقط).</p>
      {shown.length === 0 && <p className="muted">لا توجد حقول.</p>}
      {shown.map((field, index) => {
        const id = `preview-${index}`;
        const label = field.label === '' ? 'بدون عنوان' : field.label;
        const mark = field.required ? ' *' : '';
        return field.type === 'checkbox' ? (
          <div className="field check" key={fields[index].key}>
            <input id={id} type="checkbox" disabled />
            <label htmlFor={id}>
              {label}
              {mark}
            </label>
          </div>
        ) : (
          <div className="field" key={fields[index].key}>
            <label htmlFor={id}>
              {label}
              {mark}
            </label>
            <PreviewControl field={field} id={id} />
          </div>
        );
      })}
    </aside>
  );
}
