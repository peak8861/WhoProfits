import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  formatPercent,
  segmentPercent,
  type CostBreakdown,
} from '../../lib/chartData';
import { formatCents, type Span } from '../../lib/subscription';
import { AnimatedAmount } from './AnimatedAmount';
import { useReducedMotion } from './useReducedMotion';

type ReadyBreakdown = Extract<CostBreakdown, { status: 'ready' }>;

type Props = {
  breakdown: ReadyBreakdown;
  onLocate?: (span: Span, id: string) => void;
};

const SIZE = 240;
const CENTER = SIZE / 2;
const RADIUS = 88;
const STROKE = 26;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * 预计支出环形图：只画已知且唯一的首月价与续费价。
 * 金额来自 chartData / subscription 的整数分结果，组件本身不做任何费用计算。
 */
export function CostDonutChart({ breakdown, onLocate }: Props) {
  const reduced = useReducedMotion();
  const [drawn, setDrawn] = useState(reduced);
  const [activeId, setActiveId] = useState<'first' | 'rest' | null>(null);

  useEffect(() => {
    if (reduced) {
      setDrawn(true);
      return;
    }
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, [reduced]);

  const arcs = useMemo(() => {
    const gap = breakdown.segments.length > 1 ? CIRCUMFERENCE * 0.02 : 0;
    let cursor = 0;
    return breakdown.segments.map((segment) => {
      const fraction = breakdown.totalCents > 0 ? segment.cents / breakdown.totalCents : 0;
      const length = Math.max(0, fraction * CIRCUMFERENCE - gap);
      const offset = cursor;
      cursor += fraction * CIRCUMFERENCE;
      return { segment, length, offset };
    });
  }, [breakdown]);

  const active = breakdown.segments.find((segment) => segment.id === activeId) ?? null;
  const summary = breakdown.segments
    .map(
      (segment) =>
        `${segment.label} ${formatCents(segment.cents)} 元，占 ${formatPercent(
          segmentPercent(segment.cents, breakdown.totalCents),
        )}`,
    )
    .join('；');

  return (
    <div className="donut" data-testid="donut-chart">
      <div className="donut__figure">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="donut__svg"
          role="group"
          aria-label={`预计总支出 ${formatCents(breakdown.totalCents)} 元，按 ${breakdown.months} 个月计`}
        >
          <title>预计支出构成</title>
          <circle
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            className="donut__track"
            strokeWidth={STROKE}
            fill="none"
          />
          <g transform={`rotate(-90 ${CENTER} ${CENTER})`}>
            {arcs.map(({ segment, length, offset }) => {
              const isActive = activeId === segment.id;
              const isDimmed = activeId !== null && !isActive;
              return (
                <circle
                  key={segment.id}
                  cx={CENTER}
                  cy={CENTER}
                  r={RADIUS}
                  fill="none"
                  stroke={segment.color}
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  strokeDasharray={`${drawn ? length : 0} ${CIRCUMFERENCE}`}
                  strokeDashoffset={-offset}
                  className={`donut__segment${isActive ? ' is-active' : ''}${isDimmed ? ' is-dimmed' : ''}`}
                  style={{ '--segment-color': segment.color } as CSSProperties}
                  tabIndex={0}
                  role="button"
                  aria-label={`${segment.label} ${formatCents(segment.cents)} 元，占 ${formatPercent(
                    segmentPercent(segment.cents, breakdown.totalCents),
                  )}`}
                  onMouseEnter={() => setActiveId(segment.id)}
                  onMouseLeave={() => setActiveId(null)}
                  onFocus={() => setActiveId(segment.id)}
                  onBlur={() => setActiveId(null)}
                  onClick={() => setActiveId(segment.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setActiveId(segment.id);
                    }
                  }}
                  data-testid={`donut-segment-${segment.id}`}
                />
              );
            })}
          </g>
        </svg>
        <div className="donut__center" aria-live="off">
          {active ? (
            <>
              <span className="donut__center-label">{active.label}</span>
              <strong className="donut__center-value" data-testid="donut-active-value">
                {formatCents(active.cents)} 元
              </strong>
              <span className="donut__center-meta">
                {formatPercent(segmentPercent(active.cents, breakdown.totalCents))} ·{' '}
                {active.months} 个月
              </span>
            </>
          ) : (
            <>
              <span className="donut__center-label">预计总支出</span>
              <strong className="donut__center-value" data-testid="donut-total">
                <AnimatedAmount cents={breakdown.totalCents} />
              </strong>
              <span className="donut__center-meta">按 {breakdown.months} 个月计</span>
            </>
          )}
        </div>
      </div>

      <p className="sr-only" data-testid="donut-summary">
        预计总支出 {formatCents(breakdown.totalCents)} 元，按 {breakdown.months} 个月计。
        {summary}。
      </p>

      <ul className="donut__legend" aria-label="费用构成图例，点击可定位原文">
        {breakdown.segments.map((segment) => {
          const percent = segmentPercent(segment.cents, breakdown.totalCents);
          const canLocate = Boolean(segment.span && onLocate);
          return (
            <li key={segment.id}>
              <button
                type="button"
                className={`donut__legend-item${activeId === segment.id ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveId(segment.id)}
                onMouseLeave={() => setActiveId(null)}
                onFocus={() => setActiveId(segment.id)}
                onBlur={() => setActiveId(null)}
                onClick={() => {
                  if (segment.span && onLocate) onLocate(segment.span, `donut-${segment.id}`);
                }}
                aria-label={`${segment.label} ${formatCents(segment.cents)} 元，占 ${formatPercent(
                  percent,
                )}${canLocate ? '，点击定位原文' : ''}`}
                data-testid={`donut-legend-${segment.id}`}
              >
                <span className="donut__swatch" style={{ background: segment.color }} aria-hidden="true" />
                <span className="donut__legend-label">{segment.label}</span>
                <strong className="donut__legend-value">{formatCents(segment.cents)} 元</strong>
                <span className="donut__legend-percent">{formatPercent(percent)}</span>
                <span className="donut__legend-action" aria-hidden="true">
                  {canLocate ? '定位原文' : '—'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {breakdown.monthlySource === 'assumption' ? (
        <p className="chart-note" data-testid="donut-assumption">
          续费价来自你填写的假设价（用户假设），不是材料条款；图表只按这个假设做情景试算。
        </p>
      ) : null}
      {breakdown.totalCents <= 0 ? (
        <p className="chart-note">确认稿里的金额为 0 元，不生成比例，只显示 0 元摘要。</p>
      ) : null}

      <details className="chart-table">
        <summary>查看环形图数据表</summary>
        <table>
          <caption>预计支出构成（按 {breakdown.months} 个月计）</caption>
          <thead>
            <tr>
              <th scope="col">构成</th>
              <th scope="col">金额</th>
              <th scope="col">占比</th>
              <th scope="col">计费月数</th>
            </tr>
          </thead>
          <tbody>
            {breakdown.segments.map((segment) => (
              <tr key={segment.id}>
                <th scope="row">{segment.label}</th>
                <td>{formatCents(segment.cents)} 元</td>
                <td>{formatPercent(segmentPercent(segment.cents, breakdown.totalCents))}</td>
                <td>{segment.months}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">合计</th>
              <td>{formatCents(breakdown.totalCents)} 元</td>
              <td>{breakdown.totalCents > 0 ? '100.0%' : '—'}</td>
              <td>{breakdown.months}</td>
            </tr>
          </tbody>
        </table>
      </details>
    </div>
  );
}
