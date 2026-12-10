import { describe, expect, it, vi } from 'vitest';
import { RELOAD_GAP_MS, RELOAD_KEY, reloadForNewVersion, watchStaleChunks } from './staleChunks.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    data,
  };
}

describe('reloadForNewVersion (F6)', () => {
  it('reloads once and remembers when', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    expect(reloadForNewVersion({ storage, reload, now: 1_000_000 })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.data[RELOAD_KEY]).toBe('1000000');
  });

  it('does not reload again within the gap: no reload loop during an outage', () => {
    const storage = memoryStorage({ [RELOAD_KEY]: '1000000' });
    const reload = vi.fn();
    expect(reloadForNewVersion({ storage, reload, now: 1_000_000 + RELOAD_GAP_MS - 1 })).toBe(
      false,
    );
    expect(reload).not.toHaveBeenCalled();
    expect(reloadForNewVersion({ storage, reload, now: 1_000_000 + RELOAD_GAP_MS })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads when storage is blocked', () => {
    const reload = vi.fn();
    const storage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {},
    };
    expect(reloadForNewVersion({ storage, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('watchStaleChunks', () => {
  it('listens for Vite preload errors', () => {
    const target = { addEventListener: vi.fn() };
    watchStaleChunks(target);
    expect(target.addEventListener).toHaveBeenCalledWith('vite:preloadError', expect.any(Function));
  });
});
