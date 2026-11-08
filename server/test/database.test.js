import { describe, expect, it, vi } from 'vitest';
import { prisma, runInTransaction } from '../src/database/prisma.js';

vi.mock('../src/database/redis.js', () => ({ redis: {} }));

describe('runInTransaction', () => {
  it('passes your function and the default time limits to Prisma', async () => {
    const transaction = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation(async (work) => work('tx'));
    const result = await runInTransaction(async (tx) => `used ${tx}`);
    expect(result).toBe('used tx');
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      maxWait: 5_000,
      timeout: 10_000,
    });
    transaction.mockRestore();
  });

  it('lets you change a limit or set an isolation level', async () => {
    const transaction = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation(async (work) => work('tx'));
    await runInTransaction(async () => {}, { timeout: 30_000, isolationLevel: 'Serializable' });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      maxWait: 5_000,
      timeout: 30_000,
      isolationLevel: 'Serializable',
    });
    transaction.mockRestore();
  });
});
