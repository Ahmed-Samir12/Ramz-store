import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { Breadcrumbs } from './Breadcrumbs.jsx';

function renderCrumbs() {
  return render(
    <MemoryRouter>
      <Breadcrumbs
        items={[
          { label: 'الرئيسية', to: '/' },
          { label: 'الخدمات الطلابية', to: '/c/student' },
          { label: 'تصوير' },
        ]}
      />
    </MemoryRouter>,
  );
}

describe('Breadcrumbs', () => {
  it('is a labelled navigation with a list of the trail', () => {
    renderCrumbs();

    const nav = screen.getByRole('navigation', { name: 'مسار التصفح' });
    expect(nav.querySelectorAll('li')).toHaveLength(3);
  });

  it('links every item except the last, which marks the current page', () => {
    renderCrumbs();

    expect(screen.getByRole('link', { name: 'الرئيسية' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'الخدمات الطلابية' })).toHaveAttribute(
      'href',
      '/c/student',
    );
    expect(screen.queryByRole('link', { name: 'تصوير' })).not.toBeInTheDocument();
    expect(screen.getByText('تصوير')).toHaveAttribute('aria-current', 'page');
  });
});
