// A read-only picture of the form the customer will see, drawn from the JSON being edited.
// It must never crash on half-typed or odd JSON (the admin is in the middle of typing), so it checks every
// value and skips what it does not understand. All text is rendered as text; nothing is ever interpreted as HTML.

export function parseSchema(text) {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

const isText = (value) => typeof value === 'string';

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
          {(Array.isArray(field.options) ? field.options : []).filter(isText).map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      );
    default:
      return null;
  }
}

export function FormPreview({ schemaText }) {
  const schema = parseSchema(schemaText);
  const fields = Array.isArray(schema?.fields) ? schema.fields : [];
  const known = fields.filter(
    (field) =>
      field &&
      typeof field === 'object' &&
      isText(field.label) &&
      ['text', 'number', 'select', 'date', 'checkbox'].includes(field.type),
  );

  return (
    <aside className="preview" aria-label="معاينة النموذج">
      <p className="preview__note">معاينة لما سيراه العميل (للقراءة فقط).</p>
      {!schema && <p className="muted">اكتب JSON صحيحاً لتظهر المعاينة.</p>}
      {schema && known.length === 0 && <p className="muted">لا توجد حقول.</p>}
      {known.map((field, index) => {
        const id = `preview-${index}`;
        return field.type === 'checkbox' ? (
          <div className="field check" key={id}>
            <input id={id} type="checkbox" disabled />
            <label htmlFor={id}>{field.label}</label>
          </div>
        ) : (
          <div className="field" key={id}>
            <label htmlFor={id}>
              {field.label}
              {field.required === true ? ' *' : ''}
            </label>
            <PreviewControl field={field} id={id} />
          </div>
        );
      })}
    </aside>
  );
}
