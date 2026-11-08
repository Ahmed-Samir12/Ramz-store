import { vi } from 'vitest';

// Controls time in tests (needed later for the 24-hour deadline). Only timers and Date are faked.
export function useFakeClock(start = '2026-01-01T00:00:00Z') {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  });
  vi.setSystemTime(new Date(start));
  return {
    advance: (ms) => vi.advanceTimersByTimeAsync(ms),
    restore: () => vi.useRealTimers(),
  };
}
