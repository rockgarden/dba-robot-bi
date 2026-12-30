// 指标探索·手写 SVG 折线图(切片 p5-1;任务包签字点 2A:零新依赖,等价 legacy MetricTrend
// ECharts 封装的最小集——折线+分组序列+legend 显隐+tooltip+百分比/万/亿轴格式)。
// 图表语义与 graph-canvas 的 G6 关系图不同,不共载体。
import { useEffect, useId, useMemo, useState } from 'react';
import { t } from '../../shared/i18n';
import type { TrendFormat } from './explore-logic';
import { formatAxisValue, formatTrendValue } from './explore-logic';
import type { TrendSeries } from './explore-logic';

const PALETTE = [
  'var(--s2-color-primary)',
  'var(--s2-color-success)',
  'var(--s2-color-warning)',
  'var(--s2-color-accent)',
  'var(--s2-color-error)',
  'var(--s2-color-text-secondary)',
];
const VB_W = 800;
const VB_H = 320;
const PAD = { left: 60, right: 16, top: 20, bottom: 30 };

/** y 轴 4 段刻度(0 基线;含负值时下探到 min)。 */
function computeTicks(minValue: number, maxValue: number): number[] {
  const low = Math.min(0, minValue);
  const high = maxValue === low ? low + 1 : maxValue;
  const span = high - low;
  const raw = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(Math.abs(raw) || 1));
  const step = Math.ceil(raw / magnitude) * magnitude;
  const start = Math.floor(low / step) * step;
  const end = Math.ceil(high / step) * step;
  const ticks: number[] = [];
  for (let value = start; value <= end + step / 2; value += step) {
    ticks.push(Number(value.toFixed(6)));
  }
  return ticks;
}

export function TrendChart(props: {
  dates: string[];
  series: TrendSeries[];
  format: TrendFormat;
  testIdPrefix?: string;
}) {
  const { dates, series, format, testIdPrefix = 'explore' } = props;
  const gradId = useId();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  useEffect(() => {
    setHoverIndex(null);
  }, [dates, series]);

  const colorByName = useMemo(() => {
    const map = new Map<string, string>();
    series.forEach((item, index) => {
      map.set(item.name, PALETTE[index % PALETTE.length] ?? 'var(--s2-color-primary)');
    });
    return map;
  }, [series]);

  const visibleSeries = useMemo(
    () => series.filter((item) => !hidden.has(item.name)),
    [series, hidden],
  );

  const { points, xAt, yAt, ticks } = useMemo(() => {
    const values = visibleSeries.flatMap((item) => item.values).filter((v): v is number => v != null);
    const maxValue = values.length ? Math.max(...values) : 1;
    const minValue = values.length ? Math.min(...values) : 0;
    const axis = computeTicks(minValue, maxValue);
    const yMin = axis[0] ?? 0;
    const yMax = axis[axis.length - 1] ?? 1;
    const plotW = VB_W - PAD.left - PAD.right;
    const plotH = VB_H - PAD.top - PAD.bottom;
    const xOf = (index: number) =>
      dates.length <= 1 ? PAD.left + plotW / 2 : PAD.left + (index / (dates.length - 1)) * plotW;
    const yOf = (value: number) => PAD.top + plotH - ((value - yMin) / (yMax - yMin || 1)) * plotH;
    const pts = visibleSeries.map((item) => ({
      name: item.name,
      points: item.values.map((value, index) => ({
        x: xOf(index),
        y: value == null ? null : yOf(value),
      })),
    }));
    return { points: pts, xAt: xOf, yAt: yOf, ticks: axis };
  }, [visibleSeries, dates.length]);

  const plotW = VB_W - PAD.left - PAD.right;
  const plotH = VB_H - PAD.top - PAD.bottom;
  const labelEvery = Math.max(1, Math.ceil(dates.length / 8));

  if (dates.length === 0 || series.length === 0) {
    return (
      <p className="s2-empty" data-testid={`${testIdPrefix}-chart-empty`}>
        {t('metricExplore.chart.empty')}
      </p>
    );
  }

  const safeHoverIndex = hoverIndex != null && hoverIndex < dates.length ? hoverIndex : null;
  const hoverX = safeHoverIndex != null ? xAt(safeHoverIndex) : null;

  return (
    <div className="s2-trend-wrap" data-testid={`${testIdPrefix}-chart`}>
      {series.length > 1 && (
        <div className="s2-trend-legend" data-testid={`${testIdPrefix}-legend`}>
          {series.map((item, index) => (
            <button
              key={item.name}
              type="button"
              className={`s2-trend-legend-item${hidden.has(item.name) ? ' s2-trend-legend-off' : ''}`}
              data-testid={`${testIdPrefix}-legend-${index}`}
              aria-pressed={!hidden.has(item.name)}
              onClick={() =>
                setHidden((prev) => {
                  const next = new Set(prev);
                  if (next.has(item.name)) {
                    next.delete(item.name);
                  } else {
                    next.add(item.name);
                  }
                  return next;
                })
              }
            >
              <span className="s2-trend-swatch" style={{ background: PALETTE[index % PALETTE.length] }} />
              {item.name}
            </button>
          ))}
        </div>
      )}
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        role="img"
        aria-label={t('metricExplore.chart.title')}
        onMouseMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width <= 0) {
            return;
          }
          const ratio = (event.clientX - rect.left) / rect.width;
          const x = ratio * VB_W;
          if (dates.length <= 1) {
            setHoverIndex(0);
            return;
          }
          const index = Math.round(((x - PAD.left) / plotW) * (dates.length - 1));
          setHoverIndex(Math.max(0, Math.min(dates.length - 1, index)));
        }}
        onMouseLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--s2-color-primary)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--s2-color-primary)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={yAt(tick)}
              y2={yAt(tick)}
              className="s2-trend-grid"
            />
            <text x={PAD.left - 6} y={yAt(tick) + 4} textAnchor="end" className="s2-trend-axis">
              {formatAxisValue(tick)}
            </text>
          </g>
        ))}
        <line
          x1={PAD.left}
          x2={PAD.left + plotW}
          y1={PAD.top + plotH}
          y2={PAD.top + plotH}
          className="s2-trend-axis-line"
        />
        {dates.map((date, index) =>
          index % labelEvery === 0 || index === dates.length - 1 ? (
            <text
              key={date}
              x={xAt(index)}
              y={VB_H - 8}
              textAnchor="middle"
              className="s2-trend-axis"
            >
              {date.slice(5)}
            </text>
          ) : null,
        )}
        {hoverX != null && safeHoverIndex != null && dates.length > 1 && (
          <line x1={hoverX} x2={hoverX} y1={PAD.top} y2={PAD.top + plotH} className="s2-trend-hover" />
        )}
        {series.length === 1 &&
          points[0] &&
          (() => {
            const validPts = points[0].points.filter(
              (pt): pt is { x: number; y: number } => pt.y != null,
            );
            const firstPt = validPts[0];
            const lastPt = validPts[validPts.length - 1];
            if (validPts.length < 2 || !firstPt || !lastPt) {
              return null;
            }
            const baseY = Math.max(PAD.top, Math.min(PAD.top + plotH, yAt(0)));
            const d = [
              `M ${firstPt.x} ${baseY}`,
              ...validPts.map((pt) => `L ${pt.x} ${pt.y}`),
              `L ${lastPt.x} ${baseY}`,
              'Z',
            ].join(' ');
            return <path d={d} fill={`url(#${gradId})`} />;
          })()}
        {points.map((line, index) => {
          const stroke = colorByName.get(line.name) ?? 'var(--s2-color-primary)';
          const validPts = line.points.filter(
            (pt): pt is { x: number; y: number } => pt.y != null,
          );
          const showAllDots = validPts.length <= 35;
          return (
            <g key={line.name}>
              <polyline
                data-testid={`${testIdPrefix}-series-${index}`}
                points={validPts.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                fill="none"
                stroke={stroke}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {line.points.map((pt, ptIndex) => {
                if (pt.y == null) {
                  return null;
                }
                const isHover = safeHoverIndex === ptIndex;
                if (!showAllDots && !isHover && validPts.length > 1) {
                  return null;
                }
                return (
                  <circle
                    key={`${line.name}-${ptIndex}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={isHover ? 4.5 : 3}
                    fill={stroke}
                    className="s2-trend-dot"
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
      {safeHoverIndex != null && visibleSeries.length > 0 && (
        <div
          className="s2-trend-tooltip"
          data-testid={`${testIdPrefix}-tooltip`}
          style={{ left: `${((hoverX ?? PAD.left) / VB_W) * 100}%` }}
        >
          <p className="s2-trend-tooltip-date">{dates[safeHoverIndex]}</p>
          {visibleSeries.map((item) => (
            <p key={item.name} className="s2-trend-tooltip-row">
              <span
                className="s2-trend-swatch"
                style={{ background: colorByName.get(item.name) ?? 'var(--s2-color-primary)' }}
              />
              <span className="s2-trend-tooltip-name">{item.name}</span>
              <span className="s2-trend-tooltip-value">
                {formatTrendValue(item.values[safeHoverIndex] ?? null, format)}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
