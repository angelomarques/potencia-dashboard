"use client";

import React, { useId, useMemo, useRef, useState } from "react";
import { BarChart3 } from "lucide-react";
import { KPI_META } from "@/lib/analytics/platforms";
import type { AnalyticsSeriesPoint, KpiMetricKey } from "@/lib/analytics/types";

interface StudioChartProps {
  series: AnalyticsSeriesPoint[];
  selectedMetric: KpiMetricKey;
  accentHex: string;
}

type PlotPoint = {
  x: number;
  y: number;
};

const SVG_WIDTH = 820;
const SVG_HEIGHT = 276;
const PAD = { top: 20, right: 20, bottom: 34, left: 62 };
const PLOT_WIDTH = SVG_WIDTH - PAD.left - PAD.right;
const PLOT_HEIGHT = SVG_HEIGHT - PAD.top - PAD.bottom;

function formatShortUtcDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatFullUtcDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function computeNiceScale(rawMin: number, rawMax: number): {
  min: number;
  max: number;
  ticks: number[];
} {
  if (rawMin === 0 && rawMax === 0) {
    return { min: 0, max: 4, ticks: [0, 1, 2, 3, 4] };
  }

  const span = Math.max(1, rawMax - rawMin);
  const roughStep = span / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;

  let niceNormalized = 1;
  if (normalized > 5) niceNormalized = 10;
  else if (normalized > 2) niceNormalized = 5;
  else if (normalized > 1) niceNormalized = 2;

  const step = niceNormalized * magnitude;
  const min = rawMin < 0 ? Math.floor(rawMin / step) * step : 0;
  const max = Math.ceil(rawMax / step) * step;

  const ticks: number[] = [];
  for (let v = min; v <= max + step * 0.001; v += step) {
    ticks.push(Math.round(v * 1000) / 1000);
  }
  if (ticks.length < 2) {
    ticks.push(max);
  }

  return { min, max: Math.max(max, min + step), ticks };
}

/** Fritsch-Carlson monotone cubic spline so smooth Studio curves never overshoot below zero. */
function buildMonotonePath(points: PlotPoint[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  const n = points.length;
  const dx: number[] = new Array(n - 1);
  const dy: number[] = new Array(n - 1);
  const slopes: number[] = new Array(n - 1);

  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = points[i + 1].x - points[i].x;
    dy[i] = points[i + 1].y - points[i].y;
    slopes[i] = dx[i] !== 0 ? dy[i] / dx[i] : 0;
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const alpha = tangents[i] / slopes[i];
      const beta = tangents[i + 1] / slopes[i];
      const sqSum = alpha * alpha + beta * beta;
      if (sqSum > 9) {
        const tau = 3 / Math.sqrt(sqSum);
        tangents[i] = tau * alpha * slopes[i];
        tangents[i + 1] = tau * beta * slopes[i];
      }
    }
  }

  const parts: string[] = [`M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`];
  for (let i = 0; i < n - 1; i += 1) {
    const seg = dx[i] / 3;
    const cp1x = points[i].x + seg;
    const cp1y = points[i].y + tangents[i] * seg;
    const cp2x = points[i + 1].x - seg;
    const cp2y = points[i + 1].y - tangents[i + 1] * seg;
    parts.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${points[i + 1].x.toFixed(1)} ${points[i + 1].y.toFixed(1)}`,
    );
  }
  return parts.join(" ");
}

function buildXTickIndices(length: number): number[] {
  if (length <= 1) return [0];
  if (length <= 5) return Array.from({ length }, (_, idx) => idx);
  const count = 5;
  const indices = new Set<number>();
  for (let i = 0; i < count; i += 1) {
    indices.add(Math.round((i * (length - 1)) / (count - 1)));
  }
  return Array.from(indices).sort((a, b) => a - b);
}

export function StudioChart({ series, selectedMetric, accentHex }: StudioChartProps) {
  const gradientId = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const metricMeta = KPI_META[selectedMetric];

  const hasWindowSnapshots = useMemo(
    () =>
      series.some(
        (pt) =>
          pt.views !== 0 ||
          pt.reach !== 0 ||
          pt.impressions !== 0 ||
          pt.followersTotal !== 0 ||
          pt.followersDelta !== 0 ||
          pt.engagement !== 0 ||
          pt.watchTimeMinutes !== 0 ||
          pt.messagesReceived !== 0 ||
          pt.messagesSent !== 0 ||
          pt.estimatedRevenueCents !== 0,
      ),
    [series],
  );

  const chartGeometry = useMemo(() => {
    if (series.length === 0) return null;

    const currentValues = series.map((pt) => pt[selectedMetric]);
    const prevValues = series.map((pt) => pt.prevByMetric[selectedMetric]);
    const hasPrev = prevValues.some((val) => val !== null);

    let rawMin = 0;
    let rawMax = 0;
    for (const v of currentValues) {
      if (v < rawMin) rawMin = v;
      if (v > rawMax) rawMax = v;
    }
    for (const v of prevValues) {
      if (v === null) continue;
      if (v < rawMin) rawMin = v;
      if (v > rawMax) rawMax = v;
    }

    const scale = computeNiceScale(rawMin, rawMax);
    const valRange = Math.max(1, scale.max - scale.min);

    const indexToX = (idx: number) =>
      series.length === 1
        ? PAD.left + PLOT_WIDTH / 2
        : PAD.left + (idx / (series.length - 1)) * PLOT_WIDTH;

    const valToY = (value: number) =>
      PAD.top + PLOT_HEIGHT - ((value - scale.min) / valRange) * PLOT_HEIGHT;

    const currentPoints: PlotPoint[] = currentValues.map((val, idx) => ({
      x: indexToX(idx),
      y: valToY(val),
    }));

    const prevPoints: PlotPoint[] = [];
    if (hasPrev) {
      prevValues.forEach((val, idx) => {
        if (val !== null) {
          prevPoints.push({ x: indexToX(idx), y: valToY(val) });
        }
      });
    }

    const zeroY = Math.min(Math.max(valToY(0), PAD.top), PAD.top + PLOT_HEIGHT);
    const linePath = buildMonotonePath(currentPoints);
    const areaPath =
      currentPoints.length > 1
        ? `${linePath} L ${currentPoints[currentPoints.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${currentPoints[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
        : "";
    const prevLinePath = prevPoints.length > 0 ? buildMonotonePath(prevPoints) : "";

    return {
      scale,
      hasPrev,
      valToY,
      zeroY,
      currentPoints,
      prevValues,
      linePath,
      areaPath,
      prevLinePath,
      xTickIndices: buildXTickIndices(series.length),
    };
  }, [series, selectedMetric]);

  if (!hasWindowSnapshots || !chartGeometry) {
    return (
      <div
        data-testid="analytics-chart"
        className="flex h-[276px] flex-col items-center justify-center rounded-lg border border-dashed border-border/80 bg-muted/20 px-6 text-center"
      >
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <BarChart3 className="h-5 w-5" />
        </div>
        <p className="text-sm font-medium text-foreground">
          No {metricMeta.label.toLowerCase()} data in this window
        </p>
        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
          Log a daily snapshot or sync via your analytics MCP agent to visualize{" "}
          {metricMeta.label.toLowerCase()} trends and period-over-period comparisons.
        </p>
      </div>
    );
  }

  const activeIdx =
    hoverIndex !== null && hoverIndex >= 0 && hoverIndex < series.length
      ? hoverIndex
      : null;
  const activePoint = activeIdx !== null ? series[activeIdx] : null;
  const activePlot = activeIdx !== null ? chartGeometry.currentPoints[activeIdx] : null;
  const activePrevValue =
    activeIdx !== null ? chartGeometry.prevValues[activeIdx] : null;

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || series.length === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * SVG_WIDTH;
    if (series.length === 1) {
      setHoverIndex(0);
      return;
    }
    const ratio = (svgX - PAD.left) / PLOT_WIDTH;
    const idx = Math.max(
      0,
      Math.min(series.length - 1, Math.round(ratio * (series.length - 1))),
    );
    setHoverIndex(idx);
  };

  return (
    <div data-testid="analytics-chart" className="relative select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        role="img"
        aria-label={`${metricMeta.label} time-series chart`}
        className="h-[260px] w-full overflow-visible sm:h-[276px]"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accentHex} stopOpacity="0.28" />
            <stop offset="85%" stopColor={accentHex} stopOpacity="0.03" />
            <stop offset="100%" stopColor={accentHex} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines & Y-axis ticks */}
        {chartGeometry.scale.ticks.map((tick) => {
          const y = chartGeometry.valToY(tick);
          const isZero = tick === 0;
          return (
            <g key={tick}>
              <line
                x1={PAD.left}
                x2={SVG_WIDTH - PAD.right}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={isZero ? 0.18 : 0.08}
                strokeDasharray={isZero ? undefined : "3 4"}
              />
              <text
                x={PAD.left - 10}
                y={y + 4}
                textAnchor="end"
                className="fill-muted-foreground text-[11px] tabular-nums"
              >
                {metricMeta.format(tick)}
              </text>
            </g>
          );
        })}

        {/* X-axis date ticks */}
        {chartGeometry.xTickIndices.map((idx) => {
          const point = series[idx];
          const plot = chartGeometry.currentPoints[idx];
          const anchor =
            idx === 0 && series.length > 1
              ? "start"
              : idx === series.length - 1 && series.length > 1
                ? "end"
                : "middle";
          return (
            <text
              key={point.date}
              x={plot.x}
              y={SVG_HEIGHT - 8}
              textAnchor={anchor}
              className="fill-muted-foreground text-[11px]"
            >
              {formatShortUtcDate(point.date)}
            </text>
          );
        })}

        {/* Area fill */}
        {chartGeometry.areaPath ? (
          <path d={chartGeometry.areaPath} fill={`url(#${gradientId})`} />
        ) : null}

        {/* Previous period dashed comparison curve */}
        {chartGeometry.prevLinePath ? (
          <path
            d={chartGeometry.prevLinePath}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.35}
            strokeWidth={1.75}
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
        ) : null}

        {/* Primary period curve */}
        {chartGeometry.linePath ? (
          <path
            d={chartGeometry.linePath}
            fill="none"
            stroke={accentHex}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {/* Single-point marker */}
        {chartGeometry.currentPoints.length === 1 ? (
          <circle
            cx={chartGeometry.currentPoints[0].x}
            cy={chartGeometry.currentPoints[0].y}
            r={4.5}
            fill={accentHex}
            stroke="var(--card)"
            strokeWidth={2}
          />
        ) : null}

        {/* Interactive hover crosshair & markers */}
        {activePlot && activePoint ? (
          <g>
            <line
              x1={activePlot.x}
              x2={activePlot.x}
              y1={PAD.top}
              y2={PAD.top + PLOT_HEIGHT}
              stroke="currentColor"
              strokeOpacity={0.25}
              strokeDasharray="3 3"
            />
            {activePrevValue !== null ? (
              <circle
                cx={activePlot.x}
                cy={chartGeometry.valToY(activePrevValue)}
                r={4}
                fill="var(--muted-foreground)"
                stroke="var(--card)"
                strokeWidth={2}
              />
            ) : null}
            <circle
              cx={activePlot.x}
              cy={activePlot.y}
              r={7}
              fill={accentHex}
              fillOpacity={0.18}
            />
            <circle
              cx={activePlot.x}
              cy={activePlot.y}
              r={4.5}
              fill={accentHex}
              stroke="var(--card)"
              strokeWidth={2}
            />
          </g>
        ) : null}
      </svg>

      {/* Floating tooltip */}
      {activePlot && activePoint ? (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-[180px] rounded-lg border border-border/90 bg-popover/95 px-3 py-2 text-xs shadow-lg backdrop-blur-sm"
          style={{
            left: `${(activePlot.x / SVG_WIDTH) * 100}%`,
            transform:
              activePlot.x > SVG_WIDTH * 0.62
                ? "translateX(calc(-100% - 12px))"
                : "translateX(12px)",
          }}
        >
          <div className="font-medium text-foreground">
            {formatFullUtcDate(activePoint.date)}
          </div>
          <div className="mt-1 flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: accentHex }}
              />
              {metricMeta.label}
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {metricMeta.format(activePoint[selectedMetric])}
            </span>
          </div>
          {activePoint.prevDate && activePrevValue !== null ? (
            <div className="mt-1 flex items-center justify-between gap-4 border-t border-border/60 pt-1 text-[11px] text-muted-foreground">
              <span>vs {formatShortUtcDate(activePoint.prevDate)}</span>
              <span className="font-medium tabular-nums">
                {metricMeta.format(activePrevValue)}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Legend */}
      <div className="mt-1 flex items-center justify-end gap-4 px-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-0.5 w-3.5 rounded-full"
            style={{ backgroundColor: accentHex }}
          />
          Current period
        </span>
        {chartGeometry.hasPrev ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3.5 border-t-2 border-dashed border-muted-foreground/60" />
            Previous period
          </span>
        ) : null}
      </div>
    </div>
  );
}
