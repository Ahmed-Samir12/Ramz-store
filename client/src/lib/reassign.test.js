import { describe, expect, it } from 'vitest';
import { isFull, REASONS, targetsFor } from './reassign.js';

const board = {
  branches: [
    {
      id: 1,
      employees: [
        { id: 7, openTickets: 2, capacity: 3 },
        { id: 8, openTickets: 3, capacity: 3 },
      ],
    },
    { id: 2, employees: [{ id: 20, openTickets: 0, capacity: 3 }] },
  ],
};

describe('targetsFor', () => {
  it('lists the employees of the ticket branch except its owner', () => {
    expect(targetsFor(board, { branchId: 1, employeeId: 7 }).map((e) => e.id)).toEqual([8]);
  });

  it('is empty for an unknown branch or before the board has loaded', () => {
    expect(targetsFor(board, { branchId: 99, employeeId: 7 })).toEqual([]);
    expect(targetsFor(undefined, { branchId: 1, employeeId: 7 })).toEqual([]);
  });
});

describe('isFull', () => {
  it('is true at and above capacity (capacity can be lowered below the open count)', () => {
    expect(isFull({ openTickets: 2, capacity: 3 })).toBe(false);
    expect(isFull({ openTickets: 3, capacity: 3 })).toBe(true);
    expect(isFull({ openTickets: 4, capacity: 3 })).toBe(true);
  });
});

describe('REASONS', () => {
  it('has the five codes of the server, ending with "other"', () => {
    expect(REASONS.map((r) => r.code)).toEqual([
      'EMPLOYEE_UNAVAILABLE',
      'WORKLOAD_BALANCE',
      'EMPLOYEE_REQUEST',
      'SPECIALIST_NEEDED',
      'OTHER',
    ]);
  });
});
