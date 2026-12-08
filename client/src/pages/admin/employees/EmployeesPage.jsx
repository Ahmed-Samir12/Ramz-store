import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../../api/http.js';
import { DashboardHeader } from '../../../components/dashboard/DashboardHeader.jsx';
import { Icon } from '../../../components/Icon.jsx';
import { QueryBoundary } from '../../../components/QueryBoundary.jsx';
import { useApi } from '../../../hooks/useApi.js';
import { usePageTitle } from '../../../hooks/usePageTitle.js';
import { EmployeeForm } from './EmployeeForm.jsx';
import { TemporaryPassword } from './TemporaryPassword.jsx';

// Employee management (ADR-047), on the API that exists since T1.6 (ADR-022): list, add, then open one employee to
// edit, switch on or off, or reset the password. Admin accounts are listed but cannot be changed here (the server
// refuses with ADMIN_ACCOUNT_PROTECTED): they are managed from the command line.
export function EmployeesPage() {
  usePageTitle('الموظفون');
  const query = useApi('/admin/employees');
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState(null); // { name, password } shown once

  return (
    <>
      <DashboardHeader
        title="الموظفون"
        titleId="employees-title"
        subtitle="إضافة الموظفين وتعديل بياناتهم وفروعهم وسعتهم، وإيقاف الحسابات."
      >
        {!adding && (
          <button type="button" className="btn btn--small" onClick={() => setAdding(true)}>
            <Icon name="plus" size={18} />
            إضافة موظف
          </button>
        )}
      </DashboardHeader>

      {created && (
        <TemporaryPassword
          name={created.name}
          password={created.password}
          onDone={() => setCreated(null)}
        />
      )}

      {adding && (
        <section className="dash-section account-card" aria-labelledby="add-employee-title">
          <h2 id="add-employee-title" className="dash-section__title">
            إضافة موظف
          </h2>
          <EmployeeForm
            submitLabel="إضافة"
            onSubmit={(body) => api.post('/admin/employees', body)}
            onSaved={(result) => {
              setAdding(false);
              setCreated({ name: result.employee.fullName, password: result.temporaryPassword });
              query.reload();
            }}
            onCancel={() => setAdding(false)}
          />
        </section>
      )}

      <QueryBoundary query={query}>
        {(data) =>
          data.employees.length === 0 ? (
            <p className="state">لا يوجد موظفون بعد.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">قائمة الموظفين</caption>
                <thead>
                  <tr>
                    <th scope="col">الاسم</th>
                    <th scope="col">البريد</th>
                    <th scope="col">الفرع</th>
                    <th scope="col">المفتوحة / السعة</th>
                    <th scope="col">الحساب</th>
                    <th scope="col">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {data.employees.map((e) => (
                    <tr key={e.id}>
                      <th scope="row">
                        {e.fullName}
                        {e.role === 'ADMIN' && <span className="muted"> (مدير)</span>}
                      </th>
                      <td dir="ltr">{e.email}</td>
                      <td>{e.branch?.nameAr ?? '—'}</td>
                      <td>{e.role === 'ADMIN' ? '—' : `${e.openTickets} / ${e.maxOpenTickets}`}</td>
                      <td>
                        <span className={e.active ? 'badge' : 'badge badge--off'}>
                          {e.active ? 'نشط' : 'موقوف'}
                        </span>
                        {e.mustChangePassword && (
                          <span className="muted"> · لم يغيّر كلمة المرور المؤقتة</span>
                        )}
                      </td>
                      <td>
                        {e.role === 'EMPLOYEE' ? (
                          <Link
                            className="btn btn--ghost btn--small"
                            to={`/admin/employees/${e.id}`}
                          >
                            إدارة
                            <span className="sr-only"> {e.fullName}</span>
                          </Link>
                        ) : (
                          <span className="muted">من سطر الأوامر</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </QueryBoundary>
    </>
  );
}
