import { lazy } from 'react';

// Recharts is only needed by the dashboards: load it on first use, in its own chunk (ADR-045). Every chart shares one
// import, so the chunk is fetched once.
const load = () => import('./charts.jsx');

// Starts downloading the chart chunk now, without rendering anything (performance audit, ADR-063). A dashboard page
// calls it when its own module loads: the charts only mount once the statistics have answered, so without this the
// biggest chunk of the app (about 129 kB gzip) waited for the API first and was fetched after it, in series. Measured
// on /admin: the chunk request started at about 1 080 ms after navigation, after the six API answers. Calling it more
// than once is free: the browser and the module system load a module once.
export const preloadCharts = () => load().catch(() => {}); // a failure is handled when a chart really renders

export const TrendChart = lazy(() => load().then((m) => ({ default: m.TrendChart })));
export const GroupedBarChart = lazy(() => load().then((m) => ({ default: m.GroupedBarChart })));
export const HorizontalBarChart = lazy(() =>
  load().then((m) => ({ default: m.HorizontalBarChart })),
);
export const DonutChart = lazy(() => load().then((m) => ({ default: m.DonutChart })));
