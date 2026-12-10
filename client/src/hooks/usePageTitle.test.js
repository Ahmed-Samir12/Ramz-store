import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePageTitle } from './usePageTitle.js';

const SITE = 'شركة الرمز الرقمية للخدمات العامة والتعقيب';
const description = () =>
  document.querySelector('meta[name="description"]').getAttribute('content');

beforeEach(() => {
  const meta = document.createElement('meta');
  meta.name = 'description';
  meta.content = 'start';
  document.head.append(meta);
});
afterEach(() => document.querySelector('meta[name="description"]')?.remove());

describe('usePageTitle (T8.8)', () => {
  it('sets the title with the site name', () => {
    renderHook(() => usePageTitle('تتبع طلبك'));
    expect(document.title).toBe(`تتبع طلبك | ${SITE}`);
  });

  it('uses the site name alone when there is no title yet (data still loading)', () => {
    renderHook(() => usePageTitle(''));
    expect(document.title).toBe(SITE);
  });

  it('sets the description with spaces collapsed', () => {
    renderHook(() => usePageTitle('x', '  خدمة   سريعة \n ومضمونة '));
    expect(description()).toBe('خدمة سريعة ومضمونة');
  });

  it('cuts a long description to 158 characters with an ellipsis', () => {
    renderHook(() => usePageTitle('x', 'ب'.repeat(400)));
    expect(description()).toHaveLength(158);
    expect(description().endsWith('…')).toBe(true);
  });

  it('a page without a description does not keep the previous page’s one', () => {
    const { rerender } = renderHook(({ d }) => usePageTitle('x', d), {
      initialProps: { d: 'وصف الخدمة' },
    });
    expect(description()).toBe('وصف الخدمة');
    rerender({ d: undefined });
    expect(description()).not.toBe('وصف الخدمة');
  });
});
