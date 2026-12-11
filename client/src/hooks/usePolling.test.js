import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/http.js';
import { usePolling } from './usePolling.js';

// A request we finish by hand, so the test decides which answer arrives first.
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => vi.restoreAllMocks());

describe('usePolling (performance audit, ADR-063)', () => {
  it('keeps `fetching` true while the new path loads, even when the old request finishes later', async () => {
    const requests = {};
    vi.spyOn(api, 'get').mockImplementation((path) => {
      requests[path] = deferred();
      return requests[path].promise;
    });

    const { result, rerender } = renderHook(({ path }) => usePolling(path, 60_000), {
      initialProps: { path: '/a' },
    });
    await waitFor(() => expect(result.current.fetching).toBe(true));

    rerender({ path: '/b' }); // a new period: the loop for /a is replaced while its request is in flight
    await waitFor(() => expect(requests['/b']).toBeDefined());

    await act(async () => requests['/a'].resolve({ from: 'a' })); // the OLD answer arrives late
    expect(result.current.fetching).toBe(true); // /b is still loading
    expect(result.current.data).toBeUndefined(); // and /a's answer is never shown

    await act(async () => requests['/b'].resolve({ from: 'b' }));
    expect(result.current.fetching).toBe(false);
    expect(result.current.data).toEqual({ from: 'b' });
  });

  it('a late 401 of a replaced loop does not put an error on the new path', async () => {
    const requests = {};
    vi.spyOn(api, 'get').mockImplementation((path) => {
      requests[path] = deferred();
      return requests[path].promise;
    });
    const { result, rerender } = renderHook(({ path }) => usePolling(path, 60_000), {
      initialProps: { path: '/a' },
    });
    await waitFor(() => expect(requests['/a']).toBeDefined());
    rerender({ path: '/b' });
    await waitFor(() => expect(requests['/b']).toBeDefined());

    await act(async () => requests['/a'].reject(Object.assign(new Error('gone'), { status: 401 })));
    expect(result.current.error).toBeUndefined();
  });

  it('a 401 on the live loop stops polling, shows the error and clears `fetching`', async () => {
    const request = deferred();
    vi.spyOn(api, 'get').mockReturnValue(request.promise);
    const { result } = renderHook(() => usePolling('/a', 60_000));
    await waitFor(() => expect(result.current.fetching).toBe(true));
    const error = Object.assign(new Error('gone'), { status: 401 });
    await act(async () => request.reject(error));
    expect(result.current.error).toBe(error);
    expect(result.current.fetching).toBe(false);
  });
});
