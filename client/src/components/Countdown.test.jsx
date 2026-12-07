import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Countdown } from './Countdown.jsx';

// This computer's clock is deliberately wrong (the year 2035): the countdown must follow the SERVER's `serverNow`.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2035-05-05T05:05:05Z'));
});
afterEach(() => vi.useRealTimers());

const HOUR = 3600 * 1000;
const NOW = '2026-12-06T10:00:00.000Z';
const due = (ms) => new Date(Date.parse(NOW) + ms).toISOString();

describe('Countdown', () => {
  it('starts from the server clock, whatever this computer thinks the time is', () => {
    render(<Countdown dueAt={due(3 * HOUR)} serverNow={NOW} />);
    expect(screen.getByRole('timer')).toHaveTextContent('03:00:00');
  });

  it('counts down every second', () => {
    render(<Countdown dueAt={due(3 * HOUR)} serverNow={NOW} />);
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByRole('timer')).toHaveTextContent('02:59:55');
  });

  it('says the time is over at the deadline and stays there', () => {
    render(<Countdown dueAt={due(3000)} serverNow={NOW} />);
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByRole('timer')).toHaveTextContent('انتهت المهلة');
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByRole('timer')).toHaveTextContent('انتهت المهلة');
  });

  it('starts again from a newer answer of the server', () => {
    const { rerender } = render(<Countdown dueAt={due(3 * HOUR)} serverNow={NOW} />);
    act(() => vi.advanceTimersByTime(10_000));
    rerender(<Countdown dueAt={due(3 * HOUR)} serverNow={due(60_000)} />);
    expect(screen.getByRole('timer')).toHaveTextContent('02:59:00');
  });

  it('turns urgent colours on only as the deadline nears (and never relies on colour alone)', () => {
    const { rerender } = render(<Countdown dueAt={due(10 * HOUR)} serverNow={NOW} />);
    expect(screen.getByRole('timer')).toHaveClass('countdown--ok');
    rerender(<Countdown dueAt={due(HOUR / 2)} serverNow={NOW} />);
    expect(screen.getByRole('timer')).toHaveClass('countdown--danger');
    expect(screen.getByRole('timer')).toHaveTextContent('00:30:00');
  });

  it('shows a dash for a time it cannot read', () => {
    render(<Countdown dueAt="not a date" serverNow={NOW} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});
