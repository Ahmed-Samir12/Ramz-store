import { useState } from 'react';
import { Field } from '../../../components/Field.jsx';
import { useApi } from '../../../hooks/useApi.js';
import { useSubmit } from '../../../hooks/useSubmit.js';
import { fieldErrors, formMessage } from '../../../lib/apiErrors.js';

// The four fields an admin may set on an employee (ADR-022, employees.schemas.js): name, email, branch and capacity.
// There is no role, password or active field: the server would refuse them (strict schema), and the page never sends
// them. On edit only the CHANGED fields are sent, so an unchanged email is never re-checked for uniqueness.
//   onSubmit(body) -> Promise (the api call); onSaved(result) after success.
// The body to send: every field for a new employee, only the changed ones for an edit. Pure.
function requestBody(values, employee) {
  const all = {
    fullName: values.fullName.trim(),
    email: values.email.trim(),
    branchId: Number(values.branchId),
    maxOpenTickets: Number(values.maxOpenTickets),
  };
  if (!employee) return all;
  const changed = {};
  if (all.fullName !== employee.fullName) changed.fullName = all.fullName;
  if (all.email.toLowerCase() !== employee.email) changed.email = all.email;
  if (all.branchId !== employee.branchId) changed.branchId = all.branchId;
  if (all.maxOpenTickets !== employee.maxOpenTickets) changed.maxOpenTickets = all.maxOpenTickets;
  return changed;
}

export function EmployeeForm({ employee, onSubmit, onSaved, onCancel, submitLabel = 'حفظ' }) {
  const branches = useApi('/admin/branches');
  const [values, setValues] = useState({
    fullName: employee?.fullName ?? '',
    email: employee?.email ?? '',
    branchId: employee?.branchId ? String(employee.branchId) : '',
    maxOpenTickets: String(employee?.maxOpenTickets ?? 3),
  });
  const save = useSubmit(async () => onSaved(await onSubmit(requestBody(values, employee))));
  const errors = fieldErrors(save.error);
  const setValue = (name, value) => setValues((old) => ({ ...old, [name]: value }));

  async function submit(event) {
    event.preventDefault();
    await save.run();
  }

  const activeBranches = (branches.data?.branches ?? []).filter(
    (b) => b.active || b.id === employee?.branchId,
  );

  return (
    <form
      className="form"
      onSubmit={submit}
      noValidate
      aria-label={employee ? 'تعديل الموظف' : 'إضافة موظف'}
    >
      <Field
        label="الاسم الكامل"
        name="fullName"
        value={values.fullName}
        onChange={setValue}
        error={errors.fullName}
        autoComplete="off"
      />
      <Field
        label="البريد الإلكتروني"
        name="email"
        type="email"
        dir="ltr"
        value={values.email}
        onChange={setValue}
        error={errors.email}
        hint="يستخدمه الموظف لتسجيل الدخول."
        autoComplete="off"
      />
      <Field
        as="select"
        label="الفرع"
        name="branchId"
        value={values.branchId}
        onChange={setValue}
        error={errors.branchId}
      >
        <option value="">{branches.loading ? 'جارٍ تحميل الفروع…' : 'اختر الفرع…'}</option>
        {activeBranches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.nameAr}
            {b.active ? '' : ' (موقوف)'}
          </option>
        ))}
      </Field>
      <Field
        label="الحد الأقصى للطلبات المفتوحة"
        name="maxOpenTickets"
        type="number"
        inputMode="numeric"
        min="1"
        max="20"
        value={values.maxOpenTickets}
        onChange={setValue}
        error={errors.maxOpenTickets}
        hint="من 1 إلى 20. لا يُسند للموظف طلب جديد عند بلوغه هذا العدد."
      />
      {save.error && (
        <p className="alert" role="alert">
          {formMessage(save.error)}
        </p>
      )}
      <div className="actions">
        <button className="btn" type="submit" disabled={save.busy}>
          {save.busy ? 'جارٍ الحفظ…' : submitLabel}
        </button>
        {onCancel && (
          <button className="btn btn--ghost" type="button" onClick={onCancel}>
            إلغاء
          </button>
        )}
      </div>
    </form>
  );
}
