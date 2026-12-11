import { useState } from 'react';
import { api } from '../../api/http.js';
import { ActiveButton } from '../../components/ActiveButton.jsx';
import { Field } from '../../components/Field.jsx';
import { QueryBoundary } from '../../components/QueryBoundary.jsx';
import { useApi } from '../../hooks/useApi.js';
import { useSubmit } from '../../hooks/useSubmit.js';
import { fieldErrors, formMessage, issuesOf } from '../../lib/apiErrors.js';

// One screen for the simple tables (categories, service groups, branches): a list, plus a form to add or edit.
// Everything that differs between the tables is in the `config` the page passes:
//   title, path ('/admin/categories'), listKey ('categories'), columns, fields, empty (starting values)
//   field: { name, label, hint?, as?, type?, dir?, createOnly?, number?, options?, editor? }
//   `editor`: a component used instead of a text input, for a structured value (branch hours, ADR-061). It gets
//   { value, onChange(value), row, issues } and a null value is left out of the request (nothing to change).
// Slugs are `createOnly`: a slug is part of public addresses, so it never changes after creation.

function toBody(config, values, isNew) {
  const body = {};
  for (const field of config.fields) {
    if (field.createOnly && !isNew) continue;
    const raw = values[field.name];
    if (field.editor && raw === null) continue;
    body[field.name] = field.number ? Number(raw === '' ? 0 : raw) : raw;
  }
  return body;
}

function RowForm({ config, row, onSaved, onCancel }) {
  const isNew = !row;
  const [values, setValues] = useState(() => ({ ...config.empty, ...(row ?? {}) }));
  const save = useSubmit(() =>
    isNew
      ? api.post(config.path, toBody(config, values, true))
      : api.patch(`${config.path}/${row.id}`, toBody(config, values, false)),
  );
  const errors = fieldErrors(save.error);
  const issues = issuesOf(save.error);
  const setValue = (name, value) => setValues((old) => ({ ...old, [name]: value }));

  async function onSubmit(event) {
    event.preventDefault();
    if (await save.run()) onSaved();
  }

  return (
    <form className="form" onSubmit={onSubmit} noValidate aria-label={isNew ? 'إضافة' : 'تعديل'}>
      {config.fields
        .filter((field) => isNew || !field.createOnly)
        .map((field) =>
          field.editor ? (
            <field.editor
              key={field.name}
              value={values[field.name]}
              onChange={(value) => setValue(field.name, value)}
              legacyText={row?.legacyWorkingHours}
              issues={issues.filter((issue) => issue.path.split('.')[0] === field.name)}
            />
          ) : (
            <Field
              key={field.name}
              label={field.label}
              name={field.name}
              hint={field.hint}
              as={field.as}
              type={field.type}
              dir={field.dir}
              value={values[field.name] ?? ''}
              onChange={setValue}
              error={errors[field.name]}
            >
              {field.options && (
                <>
                  <option value="">اختر…</option>
                  {field.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </>
              )}
            </Field>
          ),
        )}
      {save.error && (
        <p className="alert" role="alert">
          {formMessage(save.error)}
        </p>
      )}
      <div className="actions">
        <button className="btn" type="submit" disabled={save.busy}>
          {save.busy ? 'جارٍ الحفظ…' : 'حفظ'}
        </button>
        <button className="btn btn--ghost" type="button" onClick={onCancel}>
          إلغاء
        </button>
      </div>
    </form>
  );
}

export function EntityAdmin({ config }) {
  const query = useApi(config.path);
  const [editing, setEditing] = useState(null); // null | 'new' | a row

  function done() {
    setEditing(null);
    query.reload();
  }

  return (
    <section aria-labelledby={`${config.listKey}-title`}>
      <div className="actions">
        <h2 id={`${config.listKey}-title`} className="section-title">
          {config.title}
        </h2>
        <button type="button" className="btn btn--small" onClick={() => setEditing('new')}>
          {config.addLabel}
        </button>
      </div>

      {editing && (
        <RowForm
          key={editing === 'new' ? 'new' : editing.id}
          config={config}
          row={editing === 'new' ? null : editing}
          onSaved={done}
          onCancel={() => setEditing(null)}
        />
      )}

      <QueryBoundary query={query}>
        {(data) => {
          const rows = data[config.listKey];
          if (rows.length === 0) return <p className="state">لا توجد عناصر بعد.</p>;
          return (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">{config.title}</caption>
                <thead>
                  <tr>
                    {config.columns.map((column) => (
                      <th key={column.key} scope="col">
                        {column.label}
                      </th>
                    ))}
                    <th scope="col">الحالة</th>
                    <th scope="col">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      {config.columns.map((column) => (
                        <td key={column.key}>
                          {column.render ? column.render(row) : row[column.key]}
                        </td>
                      ))}
                      <td>
                        <span className={row.active ? 'badge' : 'badge badge--off'}>
                          {row.active ? 'نشط' : 'موقوف'}
                        </span>
                      </td>
                      <td>
                        <div className="actions">
                          <button
                            type="button"
                            className="btn btn--ghost btn--small"
                            onClick={() => setEditing(row)}
                          >
                            تعديل
                          </button>
                          <ActiveButton
                            row={row}
                            path={`${config.path}/${row.id}`}
                            onDone={query.reload}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }}
      </QueryBoundary>
    </section>
  );
}
