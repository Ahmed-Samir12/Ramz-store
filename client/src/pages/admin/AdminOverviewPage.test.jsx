import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const ME = {
  staff: {
    id: 1,
    fullName: 'مدير',
    role: 'ADMIN',
    mustChangePassword: false,
  },
};

const SUMMARY = {
  branches: [
    {
      id: 1,
      nameAr: 'فرع الغروب',
      waiting: 3,
      waitingLong: 2,
      counts: {},
      employees: [],
    },
    {
      id: 2,
      nameAr: 'فرع طويق',
      waiting: 1,
      waitingLong: 0,
      counts: {},
      employees: [],
    },
  ],
};

function renderOverview() {
  return render(
    <MemoryRouter initialEntries={['/admin']}>
      <App />
    </MemoryRouter>,
  );
}

describe('admin overview queue warning', () => {
  it('shows aggregate waiting count and delayed tickets by branch', async () => {
    fakeApi({
      'GET /staff/me': ME,
      'GET /admin/availability': SUMMARY,
    });

    renderOverview();

    expect(await screen.findByRole('heading', { name: 'نظرة عامة' })).toBeInTheDocument();

    expect(await screen.findByText('4', { selector: '.stat-card p' })).toBeInTheDocument();

    expect(await screen.findByText('2', { selector: '.stat-card p' })).toBeInTheDocument();

    expect(screen.getByRole('alert')).toHaveTextContent('2 طلب مدفوع');

    expect(screen.getByRole('alert')).toHaveTextContent('فرع الغروب: 2 طلب');

    expect(
      screen.getByRole('link', {
        name: 'فتح لوحة حضور الموظفين',
      }),
    ).toHaveAttribute('href', '/admin/availability');
  });

  it('shows a clear state when no ticket exceeds 15 minutes', async () => {
    fakeApi({
      'GET /staff/me': ME,
      'GET /admin/availability': {
        branches: [
          {
            id: 1,
            nameAr: 'فرع الغروب',
            waiting: 1,
            waitingLong: 0,
            counts: {},
            employees: [],
          },
        ],
      },
    });

    renderOverview();

    expect(
      await screen.findByText('لا توجد طلبات تجاوزت مهلة الانتظار المحددة.'),
    ).toBeInTheDocument();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
