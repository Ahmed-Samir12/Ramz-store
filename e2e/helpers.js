import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';
import { e2eEnv } from './playwright.config.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// What the fixture script created for this run (see server/scripts/e2e-fixtures.js).
export const state = () => JSON.parse(readFileSync(path.join(here, '.state.json'), 'utf8'));

// Moyasar's published sandbox card (Visa, goes through the 3DS emulator). Test mode only.
export const TEST_CARD = {
  name: 'Test Customer',
  number: '4111111111111111',
  expiry: '1228',
  cvc: '123',
};

let phoneSeq = 0;
// A different, valid Saudi mobile number per booking (the booking limiter and the tracking lookup use it).
export function nextPhone() {
  phoneSeq += 1;
  return `05${String(Date.now() % 1e6).padStart(6, '0')}${String(phoneSeq).padStart(2, '0')}`;
}

export function expireDue(code) {
  execFileSync(
    process.execPath,
    ['--env-file=.env', 'scripts/e2e-fixtures.js', 'expire-due', code],
    {
      cwd: path.join(here, '../server'),
      env: { ...process.env, ...e2eEnv },
      stdio: 'inherit',
    },
  );
}

export async function signIn(page, email, password) {
  await page.goto('/staff/login');
  await page.getByLabel('البريد الإلكتروني').fill(email);
  await page.getByLabel('كلمة المرور').fill(password);
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page).not.toHaveURL(/\/staff\/login/);
}

// Home -> category -> service -> booking form -> "confirm". Returns the ticket code shown on the success screen.
export async function book(page, { phone, name = 'عميل الاختبار' }) {
  const s = state();
  await page.goto('/');
  await page
    .getByRole('link', { name: new RegExp(s.categoryName ?? 'فئة الاختبار') })
    .first()
    .click();
  await page
    .getByRole('link', { name: new RegExp(s.serviceName) })
    .first()
    .click();
  await page.getByRole('link', { name: 'احجز الخدمة' }).click();
  await page.getByLabel('الاسم الكامل').fill(name);
  await page.getByLabel('رقم الجوال').fill(phone);
  await page.getByLabel('البريد الإلكتروني').fill('e2e-customer@example.test');
  const branch = page.getByRole('radio').first();
  if (!(await branch.isChecked())) await branch.check();
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();
  const code = (
    await page
      .getByText(/^RZ-[A-Z0-9]{8}$/)
      .first()
      .textContent()
  ).trim();
  return code;
}

// The Moyasar form, typed key by key as a person would: the form reads its fields on key and change events, so
// filling them in one go leaves its own copy empty. Then the sandbox 3DS emulator with the chosen result.
export async function pay(page, code, authResult = 'AUTHENTICATED') {
  await page.goto(`/pay/${code}`);
  const field = (name) => page.locator(`.pay-form input[name="${name}"]`);
  await field('mysr-cc-name').pressSequentially(TEST_CARD.name);
  await field('mysr-cc-number').pressSequentially(TEST_CARD.number);
  await field('mysr-cc-exp').pressSequentially(TEST_CARD.expiry);
  await field('mysr-cc-csc').pressSequentially(TEST_CARD.cvc);
  await page.locator('.pay-form button[type="submit"]').click();
  await page.waitForURL(/acs_emulator/, { timeout: 60_000 });
  await page.locator('select[name="auth_result"]').selectOption(authResult);
  await page.locator('input[type="submit"], button[type="submit"]').first().click();
  await page.waitForURL(new RegExp(`/pay/${code}/return`), { timeout: 60_000 });
}

// The tracking page, reloaded until it shows `label` (the jobs run once a minute).
export async function expectTrackedStatus(page, { code, phone, label, timeout = 30_000 }) {
  await expect(async () => {
    await page.goto('/track');
    await page.getByLabel('رقم الطلب').fill(code);
    await page.getByLabel('رقم الجوال').fill(phone);
    await page.getByRole('button', { name: 'عرض حالة الطلب' }).click();
    await expect(page.locator('.track-status')).toHaveText(label, { timeout: 5_000 });
  }).toPass({ timeout, intervals: [5_000, 10_000, 15_000] });
}
