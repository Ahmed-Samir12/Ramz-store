import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Records the props every chart gives Recharts' ResponsiveContainer.
const containerProps = vi.hoisted(() => []);
vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    ResponsiveContainer: (props) => {
      containerProps.push(props);
      return null;
    },
  };
});

const { DonutChart, GroupedBarChart, HorizontalBarChart, RESIZE_THROTTLE_MS, TrendChart } =
  await import('./charts.jsx');

describe('charts resize throttle (performance audit, ADR-063)', () => {
  it('every chart re-measures at most once per throttle window, longer than the 220ms sidebar transition', () => {
    const data = [{ start: '2026-12-01', a: 1 }];
    const series = [{ key: 'a', label: 'أ', color: 'primary' }];
    render(<TrendChart data={data} xKey="start" series={series} />);
    render(<GroupedBarChart data={data} xKey="start" series={series} />);
    render(<HorizontalBarChart data={[{ name: 'أ', value: 1 }]} />);
    render(<DonutChart data={[{ name: 'أ', value: 1, color: 'primary' }]} />);

    expect(containerProps).toHaveLength(4);
    expect(RESIZE_THROTTLE_MS).toBeGreaterThan(220);
    for (const props of containerProps) expect(props.debounce).toBe(RESIZE_THROTTLE_MS);
  });
});
