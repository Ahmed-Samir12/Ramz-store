import { useState } from 'react';
import { api } from '../../api/http.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import {
  DashboardErrorState,
  DashboardSkeleton,
} from '../../components/dashboard/DashboardStates.jsx';
import { CheckboxField, Field } from '../../components/Field.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { useSubmit } from '../../hooks/useSubmit.js';
import { fieldErrors, formMessage } from '../../lib/apiErrors.js';
import { formatDateTime } from '../../lib/format.js';

// T7.5 (ADR-046): the logged-in person's own account, for both roles. The server decides everything: the account is
// always the session's (no id is ever sent), only the name and the email can change, and an email change needs the
// current password and then the link sent to the new address (ADR-047). The password itself goes through the existing POST /staff/change-password (ADR-020/021), which
// keeps this browser logged in and ends every other session.

const MIN_PASSWORD = 12; // the server rule (PASSWORD_MIN_LENGTH); the server is the real check
const ROLE_LABEL = { ADMIN: 'مدير النظام', EMPLOYEE: 'موظف' };

// ADR-047: a new email waits for its link. Shown with its expiry and a way to cancel it.
function PendingEmail({ account, onSaved }) {
  const cancel = useSubmit(async () => {
    const { account: updated } = await api.delete('/me/email/pending');
    onSaved(updated);
  });
  return (
    <div className="notice" role="status">
      <p>
        بانتظار تأكيد البريد الجديد <bdi dir="ltr">{account.pendingEmail}</bdi>. أرسلنا إليه رابطاً
        صالحاً حتى {formatDateTime(account.pendingEmailExpiresAt)}، افتحه وأنت مسجّل الدخول. يبقى
        بريدك الحالي هو بريد الدخول حتى ذلك الحين.
      </p>
      <button
        type="button"
        className="btn btn--ghost btn--small"
        disabled={cancel.busy}
        onClick={() => cancel.run()}
      >
        إلغاء تغيير البريد
      </button>
      {cancel.error && (
        <p className="alert" role="alert">
          {formMessage(cancel.error)}
        </p>
      )}
    </div>
  );
}

function ProfileSection({ account, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState({ fullName: '', email: '', currentPassword: '' });
  const [saved, setSaved] = useState(false);
  const emailChanged = editing && values.email.trim().toLowerCase() !== account.email;

  const submit = useSubmit(async () => {
    const body = {};
    if (values.fullName.trim() !== account.fullName) body.fullName = values.fullName;
    if (emailChanged) {
      body.email = values.email;
      body.currentPassword = values.currentPassword;
    }
    if (Object.keys(body).length === 0) return;
    const { account: updated } = await api.patch('/me', body);
    onSaved(updated);
  });
  const errors = fieldErrors(submit.error);
  const setValue = (name, value) => setValues((old) => ({ ...old, [name]: value }));

  function startEditing() {
    setValues({ fullName: account.fullName, email: account.email, currentPassword: '' });
    setSaved(false);
    setEditing(true);
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (await submit.run()) {
      setEditing(false);
      setSaved(true);
    }
  }

  return (
    <section className="account-card account-card--profile" aria-labelledby="profile-title">
      <div className="account-card__head">
        <h2 id="profile-title">المعلومات الشخصية</h2>
        {!editing && (
          <button type="button" className="btn btn--ghost btn--small" onClick={startEditing}>
            تعديل
          </button>
        )}
      </div>
      {saved && (
        <p className="notice notice--ok" role="status">
          حُفظت التغييرات.
        </p>
      )}
      {!editing && account.pendingEmail && <PendingEmail account={account} onSaved={onSaved} />}
      {!editing ? (
        <dl className="account-facts">
          <div>
            <dt>الاسم الكامل</dt>
            <dd>{account.fullName}</dd>
          </div>
          <div>
            <dt>البريد الإلكتروني</dt>
            <dd dir="ltr">{account.email}</dd>
          </div>
        </dl>
      ) : (
        <form className="form" onSubmit={onSubmit} noValidate>
          <Field
            label="الاسم الكامل"
            name="fullName"
            autoComplete="name"
            value={values.fullName}
            onChange={setValue}
            error={errors.fullName}
          />
          <Field
            label="البريد الإلكتروني"
            name="email"
            type="email"
            dir="ltr"
            autoComplete="email"
            value={values.email}
            onChange={setValue}
            hint="البريد هو اسم الدخول. تغييره يتطلب كلمة المرور الحالية، ثم فتح رابط نرسله إلى البريد الجديد."
            error={errors.email}
          />
          {emailChanged && (
            <Field
              label="كلمة المرور الحالية"
              name="currentPassword"
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={values.currentPassword}
              onChange={setValue}
              error={errors.currentPassword}
            />
          )}
          {submit.error && !Object.keys(errors).length && (
            <p className="alert" role="alert">
              {formMessage(submit.error)}
            </p>
          )}
          <div className="form__actions">
            <button className="btn" type="submit" disabled={submit.busy}>
              {submit.busy ? 'جارٍ الحفظ…' : 'حفظ'}
            </button>
            <button
              className="btn btn--ghost"
              type="button"
              disabled={submit.busy}
              onClick={() => setEditing(false)}
            >
              إلغاء
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function PasswordSection() {
  const { changePassword } = useAuth();
  const empty = { currentPassword: '', newPassword: '', confirmPassword: '' };
  const [values, setValues] = useState(empty);
  const [show, setShow] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [done, setDone] = useState(false);
  const submit = useSubmit(() => changePassword(values.currentPassword, values.newPassword));
  const errors = fieldErrors(submit.error);
  const setValue = (name, value) => {
    setDone(false);
    setValues((old) => ({ ...old, [name]: value }));
  };

  async function onSubmit(event) {
    event.preventDefault();
    // The confirmation is checked here only: it never leaves the browser.
    if (values.newPassword !== values.confirmPassword) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    if (await submit.run()) {
      setValues(empty);
      setDone(true);
    }
  }

  const type = show ? 'text' : 'password';
  return (
    <section className="account-card account-card--password" aria-labelledby="password-title">
      <div className="account-card__head">
        <h2 id="password-title">تغيير كلمة المرور</h2>
      </div>
      {done && (
        <p className="notice notice--ok" role="status">
          تم تغيير كلمة المرور. بقيت مسجلاً هنا، وأُنهيت جلساتك على الأجهزة الأخرى.
        </p>
      )}
      <form className="form" onSubmit={onSubmit} noValidate>
        <Field
          label="كلمة المرور الحالية"
          name="currentPassword"
          type={type}
          dir="ltr"
          autoComplete="current-password"
          value={values.currentPassword}
          onChange={setValue}
          error={errors.currentPassword}
        />
        <Field
          label="كلمة المرور الجديدة"
          name="newPassword"
          type={type}
          dir="ltr"
          autoComplete="new-password"
          value={values.newPassword}
          onChange={setValue}
          error={errors.newPassword}
        />
        <Field
          label="تأكيد كلمة المرور الجديدة"
          name="confirmPassword"
          type={type}
          dir="ltr"
          autoComplete="new-password"
          value={values.confirmPassword}
          onChange={setValue}
          error={mismatch ? 'كلمتا المرور غير متطابقتين.' : undefined}
        />
        <CheckboxField
          label="إظهار كلمات المرور"
          name="show"
          checked={show}
          onChange={(_, checked) => setShow(checked)}
        />
        <ul className="password-rules">
          <li>{MIN_PASSWORD} حرفاً على الأقل، ويُفضّل عبارة طويلة يسهل تذكرها.</li>
          <li>مختلفة عن كلمة المرور الحالية.</li>
          <li>بعد التغيير تُنهى جلساتك على الأجهزة الأخرى.</li>
        </ul>
        {submit.error && !Object.keys(errors).length && (
          <p className="alert" role="alert">
            {formMessage(submit.error)}
          </p>
        )}
        <button className="btn" type="submit" disabled={submit.busy}>
          {submit.busy ? 'جارٍ الحفظ…' : 'تغيير كلمة المرور'}
        </button>
      </form>
    </section>
  );
}

function AccountInfo({ account }) {
  return (
    <section className="account-card account-card--info" aria-labelledby="info-title">
      <div className="account-card__head">
        <h2 id="info-title">معلومات الحساب</h2>
      </div>
      <dl className="account-facts">
        <div>
          <dt>الدور</dt>
          <dd>{ROLE_LABEL[account.role] ?? account.role}</dd>
        </div>
        <div>
          <dt>حالة الحساب</dt>
          <dd>{account.active ? 'نشط' : 'موقوف'}</dd>
        </div>
        {account.branch && (
          <div>
            <dt>الفرع</dt>
            <dd>{account.branch.nameAr}</dd>
          </div>
        )}
        {account.maxOpenTickets !== null && (
          <div>
            <dt>الحد الأقصى للطلبات المفتوحة</dt>
            <dd>{account.maxOpenTickets}</dd>
          </div>
        )}
        <div>
          <dt>تاريخ إنشاء الحساب</dt>
          <dd>{formatDateTime(account.createdAt)}</dd>
        </div>
      </dl>
      <p className="muted">الدور والفرع وحالة الحساب يغيّرها المدير فقط.</p>
    </section>
  );
}

export function AccountPage() {
  usePageTitle('حسابي');
  const { renameStaff } = useAuth();
  const { data, error, reload } = useApi('/me');
  const [updated, setUpdated] = useState(null);
  const account = updated ?? data?.account;

  function onSaved(next) {
    setUpdated(next);
    renameStaff(next.fullName);
  }

  return (
    <>
      <DashboardHeader title="حسابي" subtitle="بياناتك الشخصية وكلمة المرور." />
      {error && <DashboardErrorState error={error} onRetry={reload} />}
      {!account && !error && <DashboardSkeleton size="sm" label="جارٍ تحميل الحساب…" />}
      {account && (
        <div className="account-grid">
          <ProfileSection account={account} onSaved={onSaved} />
          <PasswordSection />
          <AccountInfo account={account} />
        </div>
      )}
    </>
  );
}
