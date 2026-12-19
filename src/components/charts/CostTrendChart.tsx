import { useEffect, useMemo, useRef, useState, useId } from 'react';
import type { TrendData, TrendPoint } from '../../lib/chartData';
import { formatCents } from '../../lib/subscription';
import { ChartTooltip } from './ChartTooltip';
import { useReducedMotion } from './useReducedMotion';

type Props = {
  trend: TrendData;
  onMonthsChange: (months: number) => void;
  onLocate?: () => void;
};

const WIDTH = 720;
const HEIGHT = 280;
const PAD = { left: 54, right: 18, top: 24, bottom: 38 };

function niceCeil(value: number) {
  if (value <= 0) return 100;
  const base = Math.pow(10, Math.floor(Math.log10(value)));
  const scaled = value / base;
  const factor = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return factor * base;
}

function axisLabel(cents: number) {
  return formatCents(cents).replace(/\.00$/, '');
}

function smoothPath(points: Array<{ x: number; y: number }>) {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] ?? points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    path += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return path;
}

/**
 * 累计支出趋势：横轴为订阅月份，纵轴为累计预计支出。
 * 只在首月价与续费价都明确时绘制；未知结构由外层直接显示缺口，不画空曲线。
 */
export function CostTrendChart({ trend, onMonthsChange, onLocate }: Props) {
  const reduced = useReducedMotion();
  const [revealed, setRevealed] = useState(reduced);
  const [hoverMonth, setHoverMonth] = useState<number | null>(null);
  const [compare, setCompare] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const gradientId = useId().replace(/:/g, '');

  useEffect(() => {
    if (reduced) {
      setRevealed(true);
      return;
    }
    const frame = requestAnimationFrame(() => setRevealed(true));
    return () => cancelAnimationFrame(frame);
  }, [reduced]);

  const maxCents = useMemo(() => {
    const cancelPeak = compare
      ? trend.points[Math.min(trend.selectedMonths, 12) - 1].cumulativeCents
      : 0;
    return niceCeil(Math.max(trend.twelveMonthCents, cancelPeak, 1));
  }, [trend, compare]);

  const cancelPoints = useMemo(() => {
    if (!compare || trend.selectedMonths >= 12) return null;
    return trend.points.map((point) => ({
      month: point.month,
      monthCents: point.month <= trend.selectedMonths ? point.monthCents : 0,
      cumulativeCents:
        trend.points[Math.min(point.month, trend.selectedMonths) - 1].cumulativeCents,
    }));
  }, [compare, trend]);

  const plot = useMemo(() => {
    const x = (month: number) =>
      PAD.left + ((month - 1) / 11) * (WIDTH - PAD.left - PAD.right);
    const y = (cents: number) =>
      HEIGHT - PAD.bottom - (cents / maxCents) * (HEIGHT - PAD.top - PAD.bottom);
    const toPoints = (series: TrendPoint[]) =>
      series.map((point) => ({ x: x(point.month), y: y(point.cumulativeCents) }));
    return { x, y, toPoints };
  }, [maxCents]);

  const mainPoints = plot.toPoints(trend.points);
  const mainLine = smoothPath(mainPoints);
  const areaPath = `${mainLine} L ${mainPoints[mainPoints.length - 1].x} ${
    HEIGHT - PAD.bottom
  } L ${mainPoints[0].x} ${HEIGHT - PAD.bottom} Z`;
  const cancelLine = cancelPoints ? smoothPath(plot.toPoints(cancelPoints)) : '';

  const selectedPoint = trend.points[trend.selectedMonths - 1];
  const hoverPoint = hoverMonth ? trend.points[hoverMonth - 1] : null;
  const ticks = [0, 1, 2, 3].map((index) => {
    const cents = (maxCents / 3) * index;
    return { cents, y: plot.y(cents) };
  });

  function monthFromPointer(clientX: number) {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0) return null;
    const svgX = ((clientX - rect.left) / rect.width) * WIDTH;
    const ratio = (svgX - PAD.left) / (WIDTH - PAD.left - PAD.right);
    return Math.min(12, Math.max(1, Math.round(ratio * 11) + 1));
  }

  return (
    <div className="trend" data-testid="trend-chart">
      <div className="trend__head">
        <p className="chart-caption">累计预计支出 · 1–12 个月</p>
        <label className="trend__compare">
          <input
            type="checkbox"
            checked={compare}
            onChange={(event) => setCompare(event.target.checked)}
            data-testid="trend-compare"
          />
          对比提前取消（情景假设）
        </label>
      </div>

      <div className="trend__figure">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="trend__svg"
          role="img"
          aria-label={`累计预计支出趋势：第 1 个月 ${formatCents(trend.points[0].cumulativeCents)} 元，第 12 个月 ${formatCents(trend.twelveMonthCents)} 元`}
          tabIndex={0}
          onPointerMove={(event) => setHoverMonth(monthFromPointer(event.clientX))}
          onPointerLeave={() => setHoverMonth(null)}
          onBlur={() => setHoverMonth(null)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault();
              const current = hoverMonth ?? trend.selectedMonths;
              setHoverMonth(Math.min(12, Math.max(1, current + (event.key === 'ArrowRight' ? 1 : -1))));
            }
            if (event.key === 'Escape') setHoverMonth(null);
          }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
            </linearGradient>
          </defs>

          {ticks.map((tick) => (
            <g key={tick.cents}>
              <line
                x1={PAD.left}
                x2={WIDTH - PAD.right}
                y1={tick.y}
                y2={tick.y}
                className="trend__grid"
              />
              <text x={PAD.left - 10} y={tick.y + 4} className="trend__axis-label" textAnchor="end">
                {axisLabel(tick.cents)}
              </text>
            </g>
          ))}
          {[1, 3, 6, 9, 12].map((month) => (
            <text
              key={month}
              x={plot.x(month)}
              y={HEIGHT - 12}
              className="trend__axis-label"
              textAnchor="middle"
            >
              {month} 月
            </text>
          ))}

          <path
            d={areaPath}
            fill={`url(#${gradientId})`}
            className="trend__area"
            style={{ opacity: revealed ? 1 : 0 }}
          />
          <path
            d={mainLine}
            className="trend__line"
            pathLength={1}
            strokeDasharray={1}
            strokeDashoffset={revealed ? 0 : 1}
          />
          {cancelLine ? <path d={cancelLine} className="trend__line trend__line--cancel" /> : null}

          {hoverPoint ? (
            <g>
              <line
                x1={plot.x(hoverPoint.month)}
                x2={plot.x(hoverPoint.month)}
                y1={PAD.top}
                y2={HEIGHT - PAD.bottom}
                className="trend__crosshair"
              />
              <circle
                cx={plot.x(hoverPoint.month)}
                cy={plot.y(hoverPoint.cumulativeCents)}
                r={5}
                className="trend__dot"
              />
            </g>
          ) : null}

          <line
            x1={plot.x(trend.selectedMonths)}
            x2={plot.x(trend.selectedMonths)}
            y1={PAD.top}
            y2={HEIGHT - PAD.bottom}
            className="trend__selected"
          />
          <circle
            cx={plot.x(trend.selectedMonths)}
            cy={plot.y(selectedPoint.cumulativeCents)}
            r={7}
            className="trend__dot trend__dot--selected"
          />
        </svg>

        <ChartTooltip
          visible={hoverPoint !== null}
          x={hoverPoint ? (plot.x(hoverPoint.month) / WIDTH) * 100 : 0}
          y={hoverPoint ? (plot.y(hoverPoint.cumulativeCents) / HEIGHT) * 100 : 0}
        >
          {hoverPoint ? (
            <>
              <strong>第 {hoverPoint.month} 个月</strong>
              <span>当月 {formatCents(hoverPoint.monthCents)} 元</span>
              <span>累计 {formatCents(hoverPoint.cumulativeCents)} 元</span>
            </>
          ) : null}
        </ChartTooltip>
      </div>

      <div className="trend__controls">
        <label htmlFor="trend-months">订阅月数</label>
        <input
          id="trend-months"
          type="range"
          min={1}
          max={12}
          step={1}
          value={trend.selectedMonths}
          onChange={(event) => onMonthsChange(Number(event.target.value))}
          data-testid="trend-slider"
        />
        <output htmlFor="trend-months" className="trend__output" data-testid="trend-slider-output">
          {trend.selectedMonths} 个月 · 累计 {formatCents(trend.selectedCents)} 元
        </output>
      </div>

      <p className="chart-note">
        按确认稿现价逐月相加，只是预计支出，不代表已经扣款；不把月费乘 12 当成商家承诺的年费。
        {onLocate ? (
          <button type="button" className="link-button" onClick={onLocate}>
            查看续费价原文
          </button>
        ) : null}
      </p>
      {compare ? (
        <p className="chart-note chart-note--assumption" data-testid="trend-cancel-note">
          {trend.selectedMonths < 12
            ? `虚线假设第 ${trend.selectedMonths} 个月后不再扣费；材料没写取消条件，这不是条款结论，也不代表实际扣款。`
            : '已选 12 个月，提前取消线与持续订阅线重合。'}
        </p>
      ) : null}

      <p className="sr-only" data-testid="trend-summary">
        第 1 个月累计 {formatCents(trend.points[0].cumulativeCents)} 元，第{' '}
        {trend.selectedMonths} 个月累计 {formatCents(trend.selectedCents)} 元，第 12 个月累计{' '}
        {formatCents(trend.twelveMonthCents)} 元。
      </p>

      <details className="chart-table">
        <summary>查看累计支出数据表</summary>
        <table>
          <caption>1–12 个月当月费用与累计费用</caption>
          <thead>
            <tr>
              <th scope="col">月份</th>
              <th scope="col">当月费用</th>
              <th scope="col">累计费用</th>
            </tr>
          </thead>
          <tbody>
            {trend.points.map((point) => (
              <tr key={point.month}>
                <th scope="row">第 {point.month} 个月</th>
                <td>{formatCents(point.monthCents)} 元</td>
                <td>{formatCents(point.cumulativeCents)} 元</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
