import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { resetDb } from '../helpers/db.js';

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;

integrationDescribe('core database constraints', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('rejects a service with a negative price', async () => {
    const category = await prisma.category.create({
      data: {
        slug: 'student',
        nameAr: 'الخدمات الطلابية',
      },
    });

    await expect(
      prisma.service.create({
        data: {
          categoryId: category.id,
          slug: 'invalid-price-service',
          nameAr: 'خدمة اختبار',
          descriptionAr: 'خدمة للاختبار',
          priceHalalas: -100,
          requiredDocsAr: [],
          formSchema: { fields: [] },
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects an employee capacity outside 1..20', async () => {
    const branch = await prisma.branch.create({
      data: {
        nameAr: 'فرع الاختبار',
        addressAr: 'عنوان الاختبار',
        workingHours: 'يحدد لاحقًا',
      },
    });

    await expect(
      prisma.employee.create({
        data: {
          branchId: branch.id,
          email: 'employee@example.test',
          fullName: 'Test Employee',
          passwordHash: 'not-a-real-password-hash',
          maxOpenTickets: 0,
        },
      }),
    ).rejects.toThrow();
  });

  it('requires a branch for a normal employee', async () => {
    await expect(
      prisma.employee.create({
        data: {
          email: 'no-branch@example.test',
          fullName: 'Employee Without Branch',
          passwordHash: 'not-a-real-password-hash',
          role: 'EMPLOYEE',
        },
      }),
    ).rejects.toThrow();
  });

  it('allows an admin without a branch', async () => {
    const admin = await prisma.employee.create({
      data: {
        email: 'admin@example.test',
        fullName: 'Test Admin',
        passwordHash: 'not-a-real-password-hash',
        role: 'ADMIN',
      },
    });

    expect(admin.branchId).toBeNull();
    expect(admin.role).toBe('ADMIN');
  });

  it('rejects invalid branch coordinates', async () => {
    await expect(
      prisma.branch.create({
        data: {
          nameAr: 'فرع بإحداثيات خاطئة',
          addressAr: 'عنوان الاختبار',
          workingHours: 'يحدد لاحقًا',
          latitude: 91,
          longitude: 30,
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects duplicate employee emails', async () => {
    const employee = {
      email: 'duplicate@example.test',
      fullName: 'Test Employee',
      passwordHash: 'not-a-real-password-hash',
      role: 'ADMIN',
    };

    await prisma.employee.create({ data: employee });

    await expect(prisma.employee.create({ data: employee })).rejects.toThrow();
  });
});
