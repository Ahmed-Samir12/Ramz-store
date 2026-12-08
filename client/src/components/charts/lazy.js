import { lazy } from 'react';

// Recharts is only needed by the dashboards: load it on first use, in its own chunk (ADR-045). Every chart shares one
// import, so the chunk is fetched once.
const load = () => import('./charts.jsx');

export const TrendChart = lazy(() => load().then((m) => ({ default: m.TrendChart })));
export const GroupedBarChart = lazy(() => load().then((m) => ({ default: m.GroupedBarChart })));
export const HorizontalBarChart = lazy(() =>
  load().then((m) => ({ default: m.HorizontalBarChart })),
);
export const DonutChart = lazy(() => load().then((m) => ({ default: m.DonutChart })));
