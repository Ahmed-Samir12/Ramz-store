import { expect, test } from '@playwright/test';
import { book, expectTrackedStatus, expireDue, nextPhone, pay, signIn, state } from '../helpers.js';

// The whole journey (T8.5, ADR-056), in order, in one browser per person:
// the employee signs in and keeps the dashboard open (that makes them "online" for assignment), the customer books
// and pays with the sandbox card, the employee starts, completes and confirms the customer was told, and the
// customer tracks the result. Then a declined 3DS, the refund path, and the admin screens.
test.describe.configure({ mode: 'serial' });

let employee; // the employee's page, kept open for the whole run (heartbeat)
const paid = { code: null, phone: nextPhone() };

test.beforeAll(async ({ browser }) => {
  const s = state();
  employee = await (await browser.newContext()).newPage();
  await signIn(employee, s.employee, s.password);
  await expect(employee.getByRole('link', { name: 'طلباتي' })).toBeVisible();
});

test.afterAll(async () => {
  await employee?.context().close();
});

test('the customer books and pays with the sandbox card', async ({ page }) => {
  test.skip(!state().payments, 'no Moyasar test key in server/.env');
  paid.code = await book(page, { phone: paid.phone });
  expect(paid.code).toMatch(/^RZ-[A-Z0-9]{8}$/);
  await pay(page, paid.code);
  await expect(page.getByRole('heading', { name: 'تم الدفع بنجاح' })).toBeVisible({
    timeout: 60_000,
  });
});

test('the employee gets the ticket, starts, completes and confirms the customer was told', async () => {
  test.skip(!paid.code, 'needs the paid ticket');
  await expect(async () => {
    await employee.goto('/staff/tickets');
    await expect(employee.getByRole('link', { name: paid.code })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000, intervals: [5_000, 10_000] });
  await employee.getByRole('link', { name: paid.code }).first().click();

  await employee.getByRole('button', { name: 'بدء العمل' }).click();
  await employee.getByRole('button', { name: 'إنهاء الطلب' }).click();
  await employee.getByRole('button', { name: 'تأكيد الإنهاء' }).click();
  await expect(employee.getByRole('heading', { name: 'إبلاغ العميل' })).toBeVisible();
  await expect(employee.getByRole('link', { name: 'إبلاغ العميل عبر واتساب' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/966/,
  );
  await employee.getByRole('button', { name: 'تم إبلاغ العميل' }).click();
  await employee.getByRole('button', { name: 'نعم، تم الإرسال' }).click();
  await expect(employee.getByText(/تم إبلاغ العميل في/)).toBeVisible();
});

test('the customer tracks the ticket and sees it completed', async ({ page }) => {
  test.skip(!paid.code, 'needs the paid ticket');
  await expectTrackedStatus(page, { code: paid.code, phone: paid.phone, label: 'مكتمل' });
});

test('a declined 3DS shows "payment not completed" and nothing is charged', async ({ page }) => {
  test.skip(!state().payments, 'no Moyasar test key in server/.env');
  const phone = nextPhone();
  const code = await book(page, { phone });
  await pay(page, code, 'UNAUTHENTICATED');
  await expect(page.getByRole('heading', { name: 'لم تتم عملية الدفع' })).toBeVisible({
    timeout: 60_000,
  });
  await expectTrackedStatus(page, { code, phone, label: 'بانتظار الدفع' });
});

test('refund path: a paid ticket past its deadline is timed out and refunded automatically', async ({
  page,
}) => {
  test.skip(!state().payments, 'no Moyasar test key in server/.env');
  const phone = nextPhone();
  const code = await book(page, { phone });
  await pay(page, code);
  await expect(page.getByRole('heading', { name: 'تم الدفع بنجاح' })).toBeVisible({
    timeout: 60_000,
  });
  expireDue(code); // the deadline moves into the past; the sweeper and the refund worker run once a minute
  await expectTrackedStatus(page, { code, phone, label: 'تم استرداد المبلغ', timeout: 4 * 60_000 });
});

test('the admin screens open without errors', async ({ browser }) => {
  const s = state();
  const admin = await (await browser.newContext()).newPage();
  // Listening starts after sign-in: before it, the login page's "am I signed in?" call answers 401 by design.
  await signIn(admin, s.admin, s.password);
  const errors = [];
  admin.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  admin.on('pageerror', (e) => errors.push(e.message));
  admin.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  for (const route of [
    '/admin',
    '/admin/tickets',
    '/admin/refunds',
    '/admin/employees',
    '/admin/availability',
    '/admin/services',
    '/admin/categories',
    '/admin/branches',
    '/admin/notifications',
  ]) {
    await admin.goto(route);
    await expect(admin.locator('main')).toBeVisible();
    await expect(admin.locator('.state--error')).toHaveCount(0);
  }
  // (/admin/tickets lists OPEN tickets only, so the completed one is not expected there.)
  expect(errors).toEqual([]);
  await admin.context().close();
});
