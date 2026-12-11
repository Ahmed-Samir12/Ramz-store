import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';
import { joinTime, periodProblems, splitTime } from './WeeklyHoursEditor.jsx';

afterEach(() => vi.unstubAllGlobals());

const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };
const SHIFTS = [
  { open: '08:00', close: '12:00' },
  { open: '16:00', close: '23:30' },
];
const WEEK = {
  sat: SHIFTS,
  sun: SHIFTS,
  mon: SHIFTS,
  tue: SHIFTS,
  wed: SHIFTS,
  thu: SHIFTS,
  fri: [],
};
const BRANCH = {
  id: 1,
  slug: 'al-ghuroob',
  nameAr: 'حي الغروب',
  addressAr: 'شارع',
  active: true,
  weeklyHours: WEEK,
  legacyWorkingHours: null,
  hours: [
    { days: 'السبت – الخميس', times: '8:00 ص – 12:00 م، 4:00 م – 11:30 م' },
    { days: 'الجمعة', times: 'مغلق' },
  ],
};
const LEGACY = {
  ...BRANCH,
  id: 7,
  slug: 'old',
  nameAr: 'فرع قديم',
  weeklyHours: null,
  legacyWorkingHours: 'السبت الي الاثنين10 ص - 12م',
  hours: [{ days: '', times: 'السبت الي الاثنين10 ص - 12م' }],
};

function renderPage(branches = [BRANCH]) {
  const server = fakeApi({
    'GET /staff/me': ME,
    'GET /admin/branches': { branches },
    'PATCH /admin/branches/1': (path, body) => ({ branch: { ...BRANCH, ...body } }),
    'PATCH /admin/branches/7': (path, body) => ({ branch: { ...LEGACY, ...body } }),
    'POST /admin/branches': [201, { branch: BRANCH }],
  });
  render(
    <MemoryRouter initialEntries={['/admin/branches']}>
      <App />
    </MemoryRouter>,
  );
  return server;
}

const group = (name) => screen.getByRole('group', { name });
const select = (groupName, part) =>
  within(group(groupName)).getByLabelText(`${groupName}: ${part}`);

describe('time conversion (Riyadh wall clock, Arabic 12-hour)', () => {
  it('splits and joins 24-hour text', () => {
    expect(splitTime('00:00')).toEqual({ hour: 12, minute: '00', half: 'am' });
    expect(splitTime('12:30')).toEqual({ hour: 12, minute: '30', half: 'pm' });
    expect(splitTime('23:30')).toEqual({ hour: 11, minute: '30', half: 'pm' });
    expect(splitTime('24:00')).toEqual({ hour: 12, minute: '00', half: 'am' });
    expect(joinTime({ hour: 4, minute: '30', half: 'pm' }, false)).toBe('16:30');
    expect(joinTime({ hour: 12, minute: '00', half: 'am' }, false)).toBe('00:00');
    expect(joinTime({ hour: 12, minute: '00', half: 'am' }, true)).toBe('24:00'); // closing at midnight
    expect(joinTime({ hour: 12, minute: '00', half: 'pm' }, true)).toBe('12:00');
  });

  it('flags a closing time not after opening and overlapping periods', () => {
    expect(periodProblems([{ open: '09:00', close: '17:00' }])).toEqual([null]);
    expect(periodProblems([{ open: '22:00', close: '02:00' }])[0]).toMatch(/بعد وقت الفتح/);
    expect(periodProblems([{ open: '16:00', close: '24:00' }])).toEqual([null]);
    expect(
      periodProblems([
        { open: '08:00', close: '12:00' },
        { open: '11:00', close: '14:00' },
      ])[1],
    ).toMatch(/الفترة الثانية/);
  });
});

describe('admin branches page', () => {
  it('lists the hours as customers see them, with no timezone label', async () => {
    renderPage();
    const row = (await screen.findByText('حي الغروب')).closest('tr');
    expect(row).toHaveTextContent('السبت – الخميس: 8:00 ص – 12:00 م، 4:00 م – 11:30 م');
    expect(row).toHaveTextContent('الجمعة: مغلق');
    expect(row).not.toHaveTextContent(/Asia\/Riyadh/);
  });

  it('edits a weekday with switches and 12-hour pickers and sends 24-hour Riyadh time', async () => {
    const user = userEvent.setup();
    const server = renderPage();
    await user.click(await screen.findByRole('button', { name: 'تعديل' }));

    // The saved values show in 12-hour form.
    expect(select('يفتح السبت', 'الساعة')).toHaveValue('8');
    expect(select('يغلق السبت (الفترة الثانية)', 'الساعة')).toHaveValue('11');
    expect(select('يغلق السبت (الفترة الثانية)', 'صباحاً أو مساءً')).toHaveValue('pm');
    expect(screen.getByRole('switch', { name: 'الجمعة مغلق' })).not.toBeChecked();

    // Friday: open 2:00 م to midnight (12:00 ص closing = 24:00).
    await user.click(screen.getByRole('switch', { name: 'الجمعة مغلق' }));
    await user.selectOptions(select('يفتح الجمعة', 'الساعة'), '2');
    await user.selectOptions(select('يفتح الجمعة', 'صباحاً أو مساءً'), 'pm');
    await user.selectOptions(select('يغلق الجمعة', 'الساعة'), '12');
    await user.selectOptions(select('يغلق الجمعة', 'صباحاً أو مساءً'), 'am');
    // Thursday: drop the evening period.
    await user.click(
      within(screen.getByRole('switch', { name: 'الخميس مفتوح' }).closest('.hours-day')).getByRole(
        'button',
        { name: 'حذف الفترة الثانية' },
      ),
    );
    await user.click(screen.getByRole('button', { name: 'حفظ' }));

    const patch = server.calls.find((call) => call.method === 'PATCH');
    expect(patch.body.weeklyHours).toEqual({
      ...WEEK,
      thu: [{ open: '08:00', close: '12:00' }],
      fri: [{ open: '14:00', close: '24:00' }],
    });
  });

  it('warns at once when a closing time is before the opening time', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'تعديل' }));
    await user.selectOptions(select('يغلق الأحد', 'الساعة'), '7');
    await user.selectOptions(select('يغلق الأحد', 'صباحاً أو مساءً'), 'am');
    expect(screen.getByRole('alert')).toHaveTextContent('وقت الإغلاق يجب أن يكون بعد وقت الفتح');
  });

  it('shows the server refusal next to the day', async () => {
    const user = userEvent.setup();
    renderPage();
    // Same page, but the server now refuses the save (fetch is read at call time).
    fakeApi({
      'GET /staff/me': ME,
      'GET /admin/branches': { branches: [BRANCH] },
      'PATCH /admin/branches/1': [
        400,
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'x',
            details: [{ path: 'weeklyHours.mon.1.open', message: 'periods_overlap' }],
          },
        },
      ],
    });
    await user.click(await screen.findByRole('button', { name: 'تعديل' }));
    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    const monday = screen.getByRole('switch', { name: 'الاثنين مفتوح' }).closest('.hours-day');
    expect(await within(monday).findByRole('alert')).toHaveTextContent(
      'الفترة الثانية يجب أن تبدأ',
    );
  });

  it('keeps legacy text untouched until the admin chooses to enter hours', async () => {
    const user = userEvent.setup();
    const server = renderPage([LEGACY]);
    await user.click(await screen.findByRole('button', { name: 'تعديل' }));
    expect(screen.getByText(/محفوظة نصاً قديماً/)).toHaveTextContent('السبت الي الاثنين10 ص - 12م');

    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    const first = server.calls.find((call) => call.method === 'PATCH');
    expect(first.body).not.toHaveProperty('weeklyHours');

    await user.click(await screen.findByRole('button', { name: 'تعديل' }));
    await user.click(screen.getByRole('button', { name: 'إدخال الساعات لكل يوم' }));
    await user.click(screen.getByRole('switch', { name: 'السبت مغلق' }));
    await user.click(screen.getByRole('button', { name: 'نسخ أوقات السبت لكل الأيام' }));
    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    const second = server.calls.filter((call) => call.method === 'PATCH')[1];
    const day = [{ open: '09:00', close: '17:00' }];
    expect(second.body.weeklyHours).toEqual({
      sat: day,
      sun: day,
      mon: day,
      tue: day,
      wed: day,
      thu: day,
      fri: day,
    });
  });
});
