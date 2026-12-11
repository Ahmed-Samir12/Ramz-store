import { useId, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

// The Recharts wrappers of the dashboards (ADR-045). Loaded lazily (./lazy.js), so the public booking pages never
// download Recharts. Every chart here is drawn aria-hidden inside a ChartCard, which carries the text summary and the
// data table. Rules: bars and areas start at 0 (no truncated axis), integers only for counts, RTL reading order
// (time runs right to left, the value axis is on the right), Arabic tooltips.

// Colours come from the design tokens (styles/tokens.css) at run time: no colour is defined twice (ADR-026).
const TOKEN_NAMES = {
  primary: '--primary',
  indigo: '--indigo',
  navy: '--navy',
  success: '--success',
  warning: '--warning',
  danger: '--danger',
  muted: '--muted',
  line: '--line',
  blue: '--tone-blue-ink',
  lavender: '--lavender',
};

function useTokens() {
  const [tokens] = useState(() => {
    const css = getComputedStyle(document.documentElement);
    return Object.fromEntries(
      Object.entries(TOKEN_NAMES).map(([key, name]) => [key, css.getPropertyValue(name).trim()]),
    );
  });
  return tokens;
}

const colorOf = (tokens, name) => tokens[name] || tokens.primary || 'currentColor';

// How often a chart may re-measure its box while it is being resized (performance audit, ADR-063). Recharts' default
// (0) re-renders the whole chart on EVERY ResizeObserver callback. Collapsing the dashboard sidebar animates the column
// width for 220ms, so each of the five overview charts re-rendered 4 to 5 times per toggle, in 60 to 130ms main-thread
// frames (docs/performance/audit.md). Recharts turns `debounce` into a trailing-only throttle and still measures
// synchronously on mount, so the first paint is unchanged; a resize is answered once, at most this long after it
// starts. Keep it longer than the sidebar transition (dashboard.css, 220ms): one toggle then costs one chart render.
export const RESIZE_THROTTLE_MS = 250;

// Every chart sits in this box: the full width of its card, a fixed height, a throttled re-measure.
export function ChartBox({ height, children }) {
  return (
    <ResponsiveContainer width="100%" height={height} debounce={RESIZE_THROTTLE_MS}>
      {children}
    </ResponsiveContainer>
  );
}

function ChartTooltip({ active, payload, label, labelFormatter, valueFormatter }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      {label !== undefined && (
        <p className="chart-tooltip__label">{labelFormatter ? labelFormatter(label) : label}</p>
      )}
      <ul>
        {payload.map((item) => (
          <li key={item.dataKey ?? item.name}>
            <span
              className="chart-tooltip__dot"
              style={{ background: item.color ?? item.payload?.fill }}
            />
            {item.name}: <strong>{valueFormatter ? valueFormatter(item.value) : item.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

const AXIS_TICK = { fontSize: 12 };

// Counts or money over time. `series`: [{ key, label, color }] (color is a token name).
export function TrendChart({ data, xKey, xFormatter, series, valueFormatter, height = 260 }) {
  const tokens = useTokens();
  const gradientId = useId().replace(/:/g, '');
  return (
    <ChartBox height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
        {/* T8.8: each area fades out towards the axis, so overlapping series stay readable */}
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`${gradientId}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={colorOf(tokens, s.color)} stopOpacity={0.22} />
              <stop offset="100%" stopColor={colorOf(tokens, s.color)} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} stroke={tokens.line} strokeDasharray="4 4" />
        <XAxis
          dataKey={xKey}
          reversed
          tickFormatter={xFormatter}
          tick={{ ...AXIS_TICK, fill: tokens.muted }}
          tickLine={false}
          axisLine={{ stroke: tokens.line }}
          minTickGap={16}
        />
        <YAxis
          orientation="right"
          allowDecimals={false}
          domain={[0, 'auto']}
          tickFormatter={valueFormatter}
          tick={{ ...AXIS_TICK, fill: tokens.muted }}
          tickLine={false}
          axisLine={false}
          width={56}
        />
        <Tooltip
          content={<ChartTooltip labelFormatter={xFormatter} valueFormatter={valueFormatter} />}
        />
        {series.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stroke={colorOf(tokens, s.color)}
            fill={`url(#${gradientId}-${s.key})`}
            strokeWidth={2.5}
            activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }}
            isAnimationActive={false}
          />
        ))}
      </AreaChart>
    </ChartBox>
  );
}

// Side-by-side bars per bucket (collected vs refunded).
export function GroupedBarChart({ data, xKey, xFormatter, series, valueFormatter, height = 260 }) {
  const tokens = useTokens();
  return (
    <ChartBox height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }} barGap={2}>
        <CartesianGrid vertical={false} stroke={tokens.line} strokeDasharray="4 4" />
        <XAxis
          dataKey={xKey}
          reversed
          tickFormatter={xFormatter}
          tick={{ ...AXIS_TICK, fill: tokens.muted }}
          tickLine={false}
          axisLine={{ stroke: tokens.line }}
          minTickGap={16}
        />
        <YAxis
          orientation="right"
          domain={[0, 'auto']}
          tickFormatter={valueFormatter}
          tick={{ ...AXIS_TICK, fill: tokens.muted }}
          tickLine={false}
          axisLine={false}
          width={64}
        />
        <Tooltip
          cursor={{ fill: tokens.lavender }}
          content={<ChartTooltip labelFormatter={xFormatter} valueFormatter={valueFormatter} />}
        />
        {series.map((s) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            fill={colorOf(tokens, s.color)}
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ChartBox>
  );
}

// Horizontal bars, one per named item (categories, branches). Bars grow from the right (RTL).
export function HorizontalBarChart({ data, color = 'primary', valueFormatter, label = 'العدد' }) {
  const tokens = useTokens();
  const height = Math.max(120, data.length * 40 + 24);
  return (
    <ChartBox height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 4, bottom: 0, left: 16 }}>
        <CartesianGrid horizontal={false} stroke={tokens.line} />
        <XAxis
          type="number"
          reversed
          allowDecimals={false}
          domain={[0, 'auto']}
          tickFormatter={valueFormatter}
          tick={{ ...AXIS_TICK, fill: tokens.muted }}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          type="category"
          dataKey="name"
          orientation="right"
          width={110}
          tick={{ ...AXIS_TICK, fill: tokens.navy }}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          cursor={{ fill: tokens.lavender }}
          content={<ChartTooltip valueFormatter={valueFormatter} />}
        />
        <Bar
          dataKey="value"
          name={label}
          fill={colorOf(tokens, color)}
          radius={[4, 0, 0, 4]}
          maxBarSize={22}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartBox>
  );
}

// A donut of parts of a whole. `data`: [{ name, value, color }]; zero slices are dropped (they cannot be seen anyway
// and the table still lists them).
export function DonutChart({ data, valueFormatter, centerLabel, height = 240 }) {
  const tokens = useTokens();
  const slices = data.filter((d) => d.value > 0);
  return (
    <ChartBox height={height}>
      <PieChart>
        <Tooltip content={<ChartTooltip valueFormatter={valueFormatter} />} />
        <Pie
          data={slices}
          dataKey="value"
          nameKey="name"
          innerRadius="58%"
          outerRadius="88%"
          paddingAngle={slices.length > 1 ? 2 : 0}
          stroke="none"
          isAnimationActive={false}
        >
          {slices.map((slice) => (
            <Cell key={slice.name} fill={colorOf(tokens, slice.color)} />
          ))}
        </Pie>
        {centerLabel && (
          <text
            x="50%"
            y="50%"
            textAnchor="middle"
            dominantBaseline="middle"
            className="chart-center-label"
          >
            {centerLabel}
          </text>
        )}
      </PieChart>
    </ChartBox>
  );
}
