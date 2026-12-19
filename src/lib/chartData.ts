import {
  buildCostSeries,
  computeTotalCents,
  type Span,
  type SubscriptionAnalysis,
} from './subscription';

/**
 * 图表数据适配层：所有金额继续使用 lib/subscription 的整数分结果，
 * 这里只做「哪些费用可以进入比例、哪些必须列为未知」的判断，不重新算钱。
 */

export const CHART_COLORS = {
  first: '#10B981',
  rest: '#4F8EF7',
  single: '#145A46',
  gold: '#F5B942',
  mint: '#6EE7B7',
  muted: '#94A3A0',
} as const;

export type CostSegment = {
  id: 'first' | 'rest';
  label: string;
  cents: number;
  months: number;
  span: Span | null;
  color: string;
};

export type CostBreakdown =
  | {
      status: 'ready';
      months: number;
      totalCents: number;
      segments: CostSegment[];
      firstMonthCents: number;
      monthlyCents: number;
      monthlySource: 'material' | 'assumption';
    }
  | {
      status: 'blocked';
      firstMonthCents: number | null;
      reasons: string[];
    };

export type TrendPoint = {
  month: number;
  monthCents: number;
  cumulativeCents: number;
};

export type TrendData = {
  /** 持续订阅 12 个月的累计曲线 */
  points: TrendPoint[];
  selectedMonths: number;
  selectedCents: number;
  twelveMonthCents: number;
};

/** 只有状态为 ready（首月价与续费价都明确且唯一）时才允许生成比例和趋势 */
export function buildCostBreakdown(analysis: SubscriptionAnalysis, months: number): CostBreakdown {
  if (analysis.status !== 'ready') {
    return {
      status: 'blocked',
      firstMonthCents:
        analysis.status === 'insufficient' ? (analysis.firstMonth?.cents ?? null) : null,
      reasons: analysis.status === 'not-applicable' ? [] : analysis.reasons,
    };
  }

  const safeMonths = Math.min(12, Math.max(1, Math.round(months)));
  const { total, remaining, remainingMonths } = computeTotalCents(analysis, safeMonths);
  const segments: CostSegment[] = [];

  if (remainingMonths === 0 || remaining === 0) {
    segments.push({
      id: 'first',
      label: remainingMonths === 0 ? '首月费用' : `首月费用（后续每月 0 元）`,
      cents: analysis.firstMonth.cents,
      months: 1,
      span: analysis.firstMonth.span,
      color: CHART_COLORS.single,
    });
  } else if (analysis.firstMonth.cents === 0) {
    segments.push({
      id: 'rest',
      label: `后续 ${remainingMonths} 个月`,
      cents: remaining,
      months: remainingMonths,
      span: analysis.monthly.span,
      color: CHART_COLORS.single,
    });
  } else {
    segments.push({
      id: 'first',
      label: '首月费用',
      cents: analysis.firstMonth.cents,
      months: 1,
      span: analysis.firstMonth.span,
      color: CHART_COLORS.first,
    });
    segments.push({
      id: 'rest',
      label: `后续 ${remainingMonths} 个月`,
      cents: remaining,
      months: remainingMonths,
      span: analysis.monthly.span,
      color: CHART_COLORS.rest,
    });
  }

  return {
    status: 'ready',
    months: safeMonths,
    totalCents: total,
    segments,
    firstMonthCents: analysis.firstMonth.cents,
    monthlyCents: analysis.monthly.cents,
    monthlySource: analysis.monthly.source,
  };
}

export function segmentPercent(cents: number, totalCents: number) {
  if (totalCents <= 0) return 0;
  return (cents / totalCents) * 100;
}

export function formatPercent(percent: number) {
  if (percent > 0 && percent < 0.1) return '<0.1%';
  return `${percent.toFixed(1)}%`;
}

/** 1–12 个月的累计费用；提前取消由图表作为情景假设自行截断 */
export function buildTrendData(
  analysis: SubscriptionAnalysis,
  months: number,
): TrendData | null {
  if (analysis.status !== 'ready') return null;

  const safeMonths = Math.min(12, Math.max(1, Math.round(months)));
  const points = buildCostSeries(analysis, 12);
  const selectedPoint = points[safeMonths - 1];

  return {
    points,
    selectedMonths: safeMonths,
    selectedCents: selectedPoint.cumulativeCents,
    twelveMonthCents: points[11].cumulativeCents,
  };
}

/** 图表旁的文字摘要：不依赖颜色，也不把未知项写成 0 元 */
export function buildBreakdownSummary(breakdown: CostBreakdown) {
  if (breakdown.status === 'blocked') {
    return ['费用构成暂不生成：首月价或续费价还不完整，缺少的条件会单独列出。'];
  }
  return breakdown.segments.map((segment) => {
    const percent = formatPercent(segmentPercent(segment.cents, breakdown.totalCents));
    return `${segment.label} ${(segment.cents / 100).toFixed(2)} 元，占 ${percent}`;
  });
}
