import { afterEach, describe, expect, it, vi } from 'vitest';
import { startJob } from '../src/jobs/runner.js';
import { useFakeClock } from './helpers/fake-clock.js';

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
});
