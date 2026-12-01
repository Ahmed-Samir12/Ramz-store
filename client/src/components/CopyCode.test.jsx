import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyCode } from './CopyCode.jsx';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete document.execCommand;
});

describe('CopyCode', () => {
  it('shows the code as a button with a hint that says what to do', () => {
    render(<CopyCode code="RZ-ABCDEFGH" />);

    const button = screen.getByRole('button', { name: 'RZ-ABCDEFGH' });
    expect(button).toHaveAccessibleDescription('اضغط على الكود لنسخه');
  });

  it('copies the code on click and confirms it', async () => {
    const user = userEvent.setup(); // gives the page a working clipboard
    render(<CopyCode code="RZ-ABCDEFGH" />);

    await user.click(screen.getByRole('button', { name: 'RZ-ABCDEFGH' }));

    expect(await navigator.clipboard.readText()).toBe('RZ-ABCDEFGH');
    expect(screen.getByRole('status')).toHaveTextContent('تم نسخ الكود');
  });

  it('goes back to the hint after a moment', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue() } });
    render(<CopyCode code="RZ-ABCDEFGH" />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'RZ-ABCDEFGH' }));
    });
    expect(screen.getByRole('status')).toHaveTextContent('تم نسخ الكود');

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByRole('status')).toHaveTextContent('اضغط على الكود لنسخه');
  });

  it('works without the clipboard API (an http page) through the older way', async () => {
    vi.stubGlobal('navigator', {});
    document.execCommand = vi.fn(() => true);
    render(<CopyCode code="RZ-ABCDEFGH" />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'RZ-ABCDEFGH' }));
    });

    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(screen.getByRole('status')).toHaveTextContent('تم نسخ الكود');
  });

  it('says so and selects the code when copying is impossible', async () => {
    vi.stubGlobal('navigator', {});
    document.execCommand = vi.fn(() => false);
    render(<CopyCode code="RZ-ABCDEFGH" />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'RZ-ABCDEFGH' }));
    });

    expect(screen.getByRole('status')).toHaveTextContent('تعذّر النسخ');
    expect(window.getSelection().toString()).toBe('RZ-ABCDEFGH');
  });
});
