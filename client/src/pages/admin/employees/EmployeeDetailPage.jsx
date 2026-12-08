import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../../../api/http.js';
import { DashboardHeader } from '../../../components/dashboard/DashboardHeader.jsx';
import { QueryBoundary } from '../../../components/QueryBoundary.jsx';
import { useApi } from '../../../hooks/useApi.js';
import { usePageTitle } from '../../../hooks/usePageTitle.js';
import { useSubmit } from '../../../hooks/useSubmit.js';
import { formMessage } from '../../../lib/apiErrors.js';
import { EmployeeForm } from './EmployeeForm.jsx';
import { TemporaryPassword } from './TemporaryPassword.jsx';

// One employee (ADR-047): edit the four allowed fields, switch the account on or off, reset the password. Every action
// is the existing admin API (CSRF, admin-only, audited on the server). Two actions ask first, because they change
// what the employee can do right now: deactivation (refused while they hold open tickets) and a password reset (ends
// their sessions and shows a new one-time password).
//
// The employee is kept in this component's state and updated from each action's answer (PATCH, activate and
// deactivate return the employee). Reloading through useApi would show the loader and unmount the page, losing the
// one-time password before the admin could read it (found by the tests).
export function EmployeeDetailPage() {
  const { id } = useParams();
  usePageTitle('إدارة موظف');
  const query = useApi(`/admin/employees/${id}`);

  return (
    <QueryBoundary query={query}>
      {(data) => <EmployeeDetail key={data.employee.id} initial={data.employee} />}
    </QueryBoundary>
  );
}

function EmployeeDetail({ initial }) {
  const [employee, setEmployee] = useState(initial);
  const [saved, setSaved] = useState(false);
  const [password, setPassword] = useState(null);
  const [confirm, setConfirm] = useState(null); // 'deactivate' | 'reset' | null
  const base = `/admin/employees/${employee.id}`;

  const toggle = useSubmit(async () => {
    const result = await api.post(`${base}/${employee.active ? 'deactivate' : 'activate'}`, {});
    setEmployee((old) => ({ ...old, ...result.employee }));
  });
  const reset = useSubmit(async () => {
    const result = await api.post(`${base}/reset-password`, {});
    setPassword(result.temporaryPassword);
    setEmployee((old) => ({ ...old, mustChangePassword: true }));
  });

  async function onToggle() {
    setConfirm(null);
    await toggle.run();
  }

  async function onReset() {
    setConfirm(null);
    await reset.run();
  }

  return (
    <>
      <DashboardHeader
        title={employee.fullName}
        titleId="employee-title"
        subtitle={`${employee.branch?.nameAr ?? 'بلا فرع'} · ${employee.active ? 'نشط' : 'موقوف'}`}
      >
        <Link className="btn btn--ghost btn--small" to="/admin/employees">
          كل الموظفين
        </Link>
      </DashboardHeader>

      {employee.role !== 'EMPLOYEE' ? (
        <p className="alert" role="alert">
          حسابات المديرين تُدار من سطر الأوامر فقط، وليس من هذه الصفحة.
        </p>
      ) : (
        <div className="account-grid">
          <section className="account-card" aria-labelledby="edit-employee-title">
            <div className="account-card__head">
              <h2 id="edit-employee-title">البيانات</h2>
            </div>
            {saved && (
              <p className="notice notice--ok" role="status">
                حُفظت التغييرات.
              </p>
            )}
            <EmployeeForm
              key={`${employee.id}-${employee.fullName}-${employee.email}-${employee.branchId}-${employee.maxOpenTickets}`}
              employee={employee}
              onSubmit={(body) =>
                Object.keys(body).length === 0 ? Promise.resolve(null) : api.patch(base, body)
              }
              onSaved={(result) => {
                setSaved(true);
                if (result?.employee) setEmployee((old) => ({ ...old, ...result.employee }));
              }}
            />
          </section>

          <section className="account-card" aria-labelledby="account-actions-title">
            <div className="account-card__head">
              <h2 id="account-actions-title">الحساب</h2>
            </div>
            <dl className="account-facts">
              <div>
                <dt>الطلبات المفتوحة الآن</dt>
                <dd>{employee.openTickets}</dd>
              </div>
              <div>
                <dt>كلمة المرور</dt>
                <dd>{employee.mustChangePassword ? 'مؤقتة، لم تُغيَّر بعد' : 'غيّرها الموظف'}</dd>
              </div>
            </dl>

            {password && (
              <TemporaryPassword
                name={employee.fullName}
                password={password}
                onDone={() => setPassword(null)}
              />
            )}

            {confirm === 'deactivate' && (
              <div className="confirm" role="alertdialog" aria-labelledby="confirm-deactivate">
                <p id="confirm-deactivate">
                  إيقاف الحساب يمنع {employee.fullName} من الدخول ومن استلام طلبات جديدة. متابعة؟
                </p>
                <div className="actions">
                  <button type="button" className="btn btn--danger btn--small" onClick={onToggle}>
                    نعم، أوقف الحساب
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    onClick={() => setConfirm(null)}
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}
            {confirm === 'reset' && (
              <div className="confirm" role="alertdialog" aria-labelledby="confirm-reset">
                <p id="confirm-reset">
                  ستُنهى جلسات {employee.fullName} الحالية، وتظهر كلمة مرور مؤقتة جديدة مرة واحدة.
                  متابعة؟
                </p>
                <div className="actions">
                  <button type="button" className="btn btn--small" onClick={onReset}>
                    نعم، أعد التعيين
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    onClick={() => setConfirm(null)}
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}

            {!confirm && (
              <div className="actions">
                {employee.active ? (
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    disabled={toggle.busy}
                    onClick={() => setConfirm('deactivate')}
                  >
                    إيقاف الحساب
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn--small"
                    disabled={toggle.busy}
                    onClick={onToggle}
                  >
                    تفعيل الحساب
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  disabled={reset.busy}
                  onClick={() => setConfirm('reset')}
                >
                  إعادة تعيين كلمة المرور
                </button>
              </div>
            )}
            {(toggle.error || reset.error) && (
              <p className="alert" role="alert">
                {formMessage(toggle.error ?? reset.error)}
              </p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
