import { useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../../auth/AuthContext.jsx';
import { landing } from '../../auth/landing.js';
import { Field } from '../../components/Field.jsx';
import { useSubmit } from '../../hooks/useSubmit.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';

// The server answers every login failure with the same message (no hint about which part was wrong),
// and throttles attempts. We just show what it says. One exception: a CORRECT temporary password older than 72 hours
// (T8.1). Saying so helps the employee and tells an attacker nothing (they would need the password first).
const EXPIRED_TEMPORARY =
  'انتهت صلاحية كلمة المرور المؤقتة (72 ساعة). اطلب من المدير إعادة تعيينها.';
export function Login() {
  usePageTitle('دخول الموظفين');
  const { status, staff, login } = useAuth();
  const from = useLocation().state?.from;
  const [values, setValues] = useState({ email: '', password: '' });
  const submit = useSubmit(() => login(values.email, values.password));

  if (status === 'ready' && staff) return <Navigate to={landing(staff, from)} replace />;

  const setValue = (name, value) => setValues((old) => ({ ...old, [name]: value }));

  async function onSubmit(event) {
    event.preventDefault();
    // On success `login` stores the staff member and the <Navigate> above takes over.
    await submit.run();
  }

  return (
    <div className="wrap">
      <h1 className="section-title">دخول الموظفين</h1>
      <form className="form form--narrow" onSubmit={onSubmit} noValidate>
        <Field
          label="البريد الإلكتروني"
          name="email"
          type="email"
          autoComplete="username"
          dir="ltr"
          value={values.email}
          onChange={setValue}
        />
        <Field
          label="كلمة المرور"
          name="password"
          type="password"
          autoComplete="current-password"
          dir="ltr"
          value={values.password}
          onChange={setValue}
        />
        {submit.error && (
          <p className="alert" role="alert">
            {submit.error.code === 'TEMPORARY_PASSWORD_EXPIRED'
              ? EXPIRED_TEMPORARY
              : submit.error.message}
          </p>
        )}
        <button className="btn" type="submit" disabled={submit.busy}>
          {submit.busy ? 'جارٍ الدخول…' : 'دخول'}
        </button>
      </form>
    </div>
  );
}
