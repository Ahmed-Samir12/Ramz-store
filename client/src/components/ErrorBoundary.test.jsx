import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary.jsx';

function Boom() {
  throw new Error('secret customer data 0501234567');
}

describe('ErrorBoundary', () => {
  it('renders children when nothing fails', () => {
    render(
      <ErrorBoundary>
        <p>محتوى</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('محتوى')).toBeInTheDocument();
  });

  it('shows a calm Arabic message and never the error details', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('heading', { name: 'حدث خطأ غير متوقع' })).toBeInTheDocument();
    expect(screen.queryByText(/0501234567/)).not.toBeInTheDocument();
    spy.mockRestore();
  });
});
