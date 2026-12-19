import { describe, expect, it } from 'vitest';
import {
  buildCostBreakdown,
  buildTrendData,
  formatPercent,
  segmentPercent,
} from '../lib/chartData';
import { analyzeSubscription } from './subscription';

const CASE_A = '首月9.90元，次月起每月29.90元，连续包月。';
const CASE_B = '首月9.90元，次月起自动续费，价格见续费页，赠送价值100元课程。';
const CASE_C = '首月免费，次月起每月20元。';
const CASE_D = '通过小禾的专属链接购买，商品售价299元。';

describe('图表数据适配层', () => {
  it('案例 A：1 / 3 / 12 个月的构成与总额都来自整数分', () => {
    const analysis = analyzeSubscription(CASE_A);
    const one = buildCostBreakdown(analysis, 1);
    expect(one.status).toBe('ready');
    if (one.status !== 'ready') return;
    expect(one.totalCents).toBe(990);
    expect(one.segments).toHaveLength(1);
    expect(one.segments[0].label).toBe('首月费用');

    const three = buildCostBreakdown(analysis, 3);
    if (three.status !== 'ready') throw new Error('expected ready');
    expect(three.totalCents).toBe(6970);
    expect(three.segments.map((segment) => segment.cents)).toEqual([990, 5980]);

    const twelve = buildCostBreakdown(analysis, 12);
    if (twelve.status !== 'ready') throw new Error('expected ready');
    expect(twelve.totalCents).toBe(33880);
    expect(twelve.segments.map((segment) => [segment.id, segment.cents, segment.months])).toEqual([
      ['first', 990, 1],
      ['rest', 32890, 11],
    ]);
    const sum = twelve.segments.reduce((total, segment) => total + segment.cents, 0);
    expect(sum).toBe(twelve.totalCents);
    expect(formatPercent(segmentPercent(990, 33880))).toBe('2.9%');
    expect(formatPercent(segmentPercent(32890, 33880))).toBe('97.1%');
  });

  it('案例 B：续费价见续费页时阻止图表，不把 100 元赠品算进去', () => {
    const analysis = analyzeSubscription(CASE_B);
    const breakdown = buildCostBreakdown(analysis, 12);
    expect(breakdown.status).toBe('blocked');
    if (breakdown.status !== 'blocked') return;
    expect(breakdown.firstMonthCents).toBe(990);
    expect(breakdown.reasons.join('')).toContain('续费页');
    expect(buildTrendData(analysis, 12)).toBeNull();
  });

  it('案例 C：首月 0 元时只保留后续费用，12 个月 220 元', () => {
    const analysis = analyzeSubscription(CASE_C);
    const breakdown = buildCostBreakdown(analysis, 12);
    if (breakdown.status !== 'ready') throw new Error('expected ready');
    expect(breakdown.totalCents).toBe(22000);
    expect(breakdown.segments).toHaveLength(1);
    expect(breakdown.segments[0].id).toBe('rest');
    expect(breakdown.segments[0].cents).toBe(22000);
    expect(breakdown.segments[0].label).toBe('后续 11 个月');
    expect(breakdown.segments[0].span?.quote).toContain('20');
  });

  it('案例 D：一次性消费不生成订阅图表', () => {
    const analysis = analyzeSubscription(CASE_D);
    expect(analysis.status).toBe('not-applicable');
    const breakdown = buildCostBreakdown(analysis, 12);
    expect(breakdown.status).toBe('blocked');
    if (breakdown.status !== 'blocked') return;
    expect(breakdown.reasons).toEqual([]);
    expect(breakdown.firstMonthCents).toBeNull();
    expect(buildTrendData(analysis, 12)).toBeNull();
  });

  it('多价材料阻止比例与趋势，不虚构构成', () => {
    const analysis = analyzeSubscription(
      '首月9.90元。次月起每月29.90元或39.90元，具体以续费页为准。',
    );
    const breakdown = buildCostBreakdown(analysis, 12);
    expect(breakdown.status).toBe('blocked');
    if (breakdown.status !== 'blocked') return;
    expect(breakdown.reasons.join('')).toContain('多个金额');
    expect(buildTrendData(analysis, 12)).toBeNull();
  });

  it('累计趋势逐月相加，与 computeTotalCents 一致', () => {
    const analysis = analyzeSubscription(CASE_A);
    const trend = buildTrendData(analysis, 3);
    if (!trend) throw new Error('expected trend');
    expect(trend.points).toHaveLength(12);
    expect(trend.points[0]).toMatchObject({ monthCents: 990, cumulativeCents: 990 });
    expect(trend.points[1]).toMatchObject({ monthCents: 2990, cumulativeCents: 3980 });
    expect(trend.points[11].cumulativeCents).toBe(33880);
    expect(trend.selectedCents).toBe(6970);
    expect(trend.twelveMonthCents).toBe(33880);
  });

  it('占比兜底不产生 NaN 或负数', () => {
    expect(segmentPercent(0, 0)).toBe(0);
    expect(formatPercent(0)).toBe('0.0%');
    expect(formatPercent(0.04)).toBe('<0.1%');
  });
});
