import { afterEach, describe, expect, it, vi } from 'vitest';
import { startJob } from '../src/jobs/runner.js';
import { useFakeClock } from './helpers/fake-clock.js';

// The database heartbeat is replaced here (fake timers and real I/O do not mix); it has its own integration test.
const beats = vi.hoisted(() => ({ started: vi.fn(), succeeded: vi.fn(), failed: vi.fn() }));
vi.mock('../src/jobs/heartbeat.js', () => ({ heartbeat: beats }));

describe('job runner', () => {
  let clock;
  afterEach(() => clock?.restore());

  it('runs the job every interval and stops when asked', async () => {
    clock = useFakeClock();
    const run = vi.fn().mockResolvedValue();
    const stop = startJob({ name: 't', everyMs: 1000, run });

    await clock.advance(999);
    expect(run).not.toHaveBeenCalled(); // the first run is after one interval, not at startup

    await clock.advance(1);
    expect(run).toHaveBeenCalledTimes(1);

    await clock.advance(2000);
    expect(run).toHaveBeenCalledTimes(3);

    stop();
    await clock.advance(5000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('never overlaps with itself: ticks are skipped while a run is still going', async () => {
    clock = useFakeClock();
    let active = 0;
    let maxActive = 0;
    const run = vi.fn(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 2500)); // longer than two ticks
      active -= 1;
    });
    const stop = startJob({ name: 't', everyMs: 1000, run });

    await clock.advance(2000); // ticks at 1000 and 2000: the run from 1000 is still going
    expect(run).toHaveBeenCalledTimes(1);

    await clock.advance(1500); // the run ended at 3500; the next tick is 4000
    await clock.advance(500);
    expect(run).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);

    stop();
  });

  it('survives a job that throws and tries again at the next tick', async () => {
    clock = useFakeClock();
    const run = vi.fn().mockRejectedValueOnce(new Error('database is down')).mockResolvedValue();
    const stop = startJob({ name: 't', everyMs: 1000, run });

    await clock.advance(1000);
    await clock.advance(1000);

    expect(run).toHaveBeenCalledTimes(2); // the failure did not stop the timer or lock `running`
    stop();
  });

  it('stop() waits for the run in progress, then resolves (review B3, ADR-042)', async () => {
    clock = useFakeClock();
    let finished = false;
    const run = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      finished = true;
    });
    const stop = startJob({ name: 't', everyMs: 1000, run });
    await clock.advance(1000); // the run starts

    let stopped = false;
    const done = stop().then(() => {
      stopped = true;
    });
    await clock.advance(2000);
    expect(stopped).toBe(false); // still running

    await clock.advance(1000);
    await done;
    expect(finished).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('stop() resolves at once when nothing runs, and also after a run that threw', async () => {
    clock = useFakeClock();
    const run = vi.fn().mockRejectedValue(new Error('database is down'));
    const stop = startJob({ name: 't', everyMs: 1000, run });
    await expect(stop()).resolves.toBeUndefined();

    const stop2 = startJob({ name: 't', everyMs: 1000, run });
    await clock.advance(1000);
    await expect(stop2()).resolves.toBeUndefined();
  });

  it('a job that throws synchronously still runs again at the next tick', async () => {
    clock = useFakeClock();
    const run = vi.fn(() => {
      throw new Error('not async');
    });
    const stop = startJob({ name: 't', everyMs: 1000, run });

    await clock.advance(1000);
    await clock.advance(1000);

    expect(run).toHaveBeenCalledTimes(2);
    await stop();
  });

  it('writes a heartbeat before and after every run (T8.3): success with a duration, failure with the error', async () => {
    clock = useFakeClock();
    for (const fn of Object.values(beats)) fn.mockReset().mockResolvedValue();
    const boom = new Error('x');
    const run = vi.fn().mockResolvedValueOnce().mockRejectedValueOnce(boom);
    const stop = startJob({ name: 'hb', everyMs: 1000, run });
    await clock.advance(2000);
    await stop();
    expect(beats.started).toHaveBeenCalledTimes(2);
    expect(beats.succeeded).toHaveBeenCalledWith('hb', expect.any(Number));
    expect(beats.failed).toHaveBeenCalledWith('hb', boom);
  });

  it('a heartbeat that cannot be written never stops the job', async () => {
    clock = useFakeClock();
    for (const fn of Object.values(beats))
      fn.mockReset().mockRejectedValue(new Error('database is down'));
    const run = vi.fn().mockResolvedValue();
    const stop = startJob({ name: 'hb2', everyMs: 1000, run });
    await clock.advance(3000);
    await stop();
    expect(run).toHaveBeenCalledTimes(3);
    for (const fn of Object.values(beats)) fn.mockReset();
  });
});
