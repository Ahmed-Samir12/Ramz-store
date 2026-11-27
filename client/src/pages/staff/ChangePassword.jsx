import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthContext.jsx';
import { landing } from '../../auth/landing.js';
import { Field } from '../../components/Field.jsx';
import { useSubmit } from '../../hooks/useSubmit.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { fieldErrors } from '../../lib/apiErrors.js';

// The first login with a temporary password lands here (the server refuses everything else until it changes).
// The minimum length matches the server rule (PASSWORD_MIN_LENGTH = 12); the server is the real check.
const MIN_LENGTH = 12;

export function ChangePassword() {
  usePageTitle('تغيير كلمة المرور');
  const { status, staff, changePassword } = useAuth();
  const navigate = useNavigate();
  const from = useLocation().state?.from;
  const [values, setValues] = useState({ currentPassword: '', newPassword: '' });
  const submit = useSubmit(() => changePassword(values.currentPassword, values.newPassword));

  if (status === 'ready' && !staff) return <Navigate to="/staff/login" replace />;
  if (!staff) return null;

  const setValue = (name, value) => setValues((old) => ({ ...old, [name]: value }));
  const errors = fieldErrors(submit.error);

  async function onSubmit(event) {
    event.preventDefault();
    if (await submit.run())
      navigate(landing({ ...staff, mustChangePassword: false }, from), { replace: true });
  }

  return (
    <div className="wrap">
      <h1 className="section-title">تغيير كلمة المرور</h1>
      <form className="form form--narrow" onSubmit={onSubmit} noValidate>
        <Field
          label="كلمة المرور الحالية"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          dir="ltr"
          value={values.currentPassword}
          onChange={setValue}
          error={errors.currentPassword}
        />
        <Field
          label="كلمة المرور الجديدة"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          dir="ltr"
          value={values.newPassword}
          onChange={setValue}
          hint={`${MIN_LENGTH} أحرف على الأقل`}
          error={errors.newPassword}
        />
        {submit.error && !Object.keys(errors).length && (
          <p className="alert" role="alert">
            {submit.error.message}
          </p>
        )}
        <button className="btn" type="submit" disabled={submit.busy}>
          {submit.busy ? 'جارٍ الحفظ…' : 'حفظ'}
        </button>
      </form>
    </div>
  );
}
