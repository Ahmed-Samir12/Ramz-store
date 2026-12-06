import { beforeEach, describe, expect, it, vi } from 'vitest';

const svc = vi.hoisted(() => ({ assignPendingForBranch: vi.fn() }));
vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/tickets/assignment.service.js', () => svc);
vi.mock('../src/modules/tickets/assignment.repository.js', () => ({
  listBranchesWithWaitingTickets: vi.fn(async () => []),
}));

const { idle, requestAssignment } = await import('../src/modules/tickets/assignment.trigger.js');

beforeEach(() => vi.resetAllMocks());

describe('requestAssignment', () => {
  it('merges a burst for one branch into the running pass plus ONE more', async () => {
    let release;
    svc.assignPendingForBranch.mockImplementation(() => new Promise((r) => (release = r)));

    const calls = Array.from({ length: 50 }, () => requestAssignment(7));
    release(); // finishes pass 1
    await vi.waitFor(() => expect(svc.assignPendingForBranch).toHaveBeenCalledTimes(2));
    release(); // finishes pass 2
    await Promise.all(calls);

    expect(svc.assignPendingForBranch).toHaveBeenCalledTimes(2);
  });

  it('runs different branches independently', async () => {
    svc.assignPendingForBranch.mockResolvedValue([]);
    await Promise.all([requestAssignment(1), requestAssignment(2)]);
    expect(svc.assignPendingForBranch).toHaveBeenCalledWith(1);
    expect(svc.assignPendingForBranch).toHaveBeenCalledWith(2);
  });

  it('never throws, and the next request works after a failure', async () => {
    svc.assignPendingForBranch.mockRejectedValueOnce(new Error('lock timeout'));
    await expect(requestAssignment(3)).resolves.toBeUndefined();

    svc.assignPendingForBranch.mockResolvedValue([]);
    await requestAssignment(3);
    expect(svc.assignPendingForBranch).toHaveBeenCalledTimes(2);
  });
});

describe('idle (used by the test database reset)', () => {
  it('resolves at once when nothing runs, and waits for a run that is in flight', async () => {
    await idle();

    let release;
    svc.assignPendingForBranch.mockImplementation(() => new Promise((r) => (release = r)));
    requestAssignment(9);
    let finished = false;
    const waiting = idle().then(() => {
      finished = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(finished).toBe(false);

    release();
    await waiting;
    expect(finished).toBe(true);
  });
});
