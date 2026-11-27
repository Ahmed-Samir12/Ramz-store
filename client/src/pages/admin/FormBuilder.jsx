import { useState } from 'react';
import {
  createField,
  formSize,
  isLocked,
  MAX_FIELDS,
  MAX_JSON_LENGTH,
  moveField,
} from '../../lib/formBuilder.js';
import { FieldEditor, TYPE_LABELS } from './FieldEditor.jsx';

// The list of fields of a service's booking form. It owns no data: `fields` comes from the editor and every change
// goes back through `onChange`. The JSON is built only when saving (lib/formBuilder.js).
export function FormBuilder({ fields, onChange, pricingModel, errors, serverErrors }) {
  const [newType, setNewType] = useState('text');

  const update = (key, patch) =>
    onChange(fields.map((field) => (field.key === key ? { ...field, ...patch } : field)));
  const remove = (key) => onChange(fields.filter((field) => field.key !== key));
  const add = () =>
    onChange([
      ...fields,
      createField(
        newType,
        fields.map((f) => f.name),
      ),
    ]);
  const full = fields.length >= MAX_FIELDS;
  const tooLarge = formSize(fields) > MAX_JSON_LENGTH;

  return (
    <section className="builder" aria-label="حقول نموذج بيانات العميل">
      <h3 className="builder__title">حقول نموذج بيانات العميل</h3>
      <p className="field__hint">
        ممنوع طلب كلمات مرور أو رموز تحقق أو بيانات دخول (أبشر، نفاذ، قوى). المنصة لا تجمع هذه
        البيانات أبداً.
      </p>

      {fields.length === 0 && <p className="muted">لا توجد حقول بعد. أضف أول حقل من الأسفل.</p>}

      {fields.map((field, index) => (
        <FieldEditor
          key={field.key}
          field={field}
          index={index}
          total={fields.length}
          locked={isLocked(field, pricingModel)}
          errors={errors[field.key]}
          serverErrors={serverErrors[field.key]}
          onChange={update}
          onMove={(at, step) => onChange(moveField(fields, at, step))}
          onRemove={remove}
        />
      ))}

      <div className="builder__add">
        <div className="field">
          <label htmlFor="new-field-type">نوع الحقل الجديد</label>
          <select
            id="new-field-type"
            value={newType}
            onChange={(event) => setNewType(event.target.value)}
          >
            {Object.entries(TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className="btn btn--ghost" disabled={full} onClick={add}>
          إضافة حقل
        </button>
      </div>
      {full && <p className="field__hint">وصلت إلى الحد الأقصى: {MAX_FIELDS} حقلاً.</p>}
      {tooLarge && (
        <p className="alert" role="alert">
          النموذج كبير جداً، قلّل عدد الحقول أو الخيارات.
        </p>
      )}
    </section>
  );
}
