import type { ReactNode } from 'react';

type Props = {
  /** 相对图表的横向位置，0–100 */
  x: number;
  /** 相对图表的纵向位置，0–100 */
  y: number;
  visible: boolean;
  children: ReactNode;
};

/** 图表浮动提示：只作视觉补充，等价数据在数据表与文字摘要里 */
export function ChartTooltip({ x, y, visible, children }: Props) {
  if (!visible) return null;
  return (
    <div
      className="chart-tooltip"
      style={{ left: `${Math.min(96, Math.max(4, x))}%`, top: `${Math.min(94, Math.max(4, y))}%` }}
      role="presentation"
      aria-hidden="true"
    >
      {children}
    </div>
  );
}
