import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SubscriptionEstimate } from './components/SubscriptionEstimate';
import { AnimatedAmount } from './components/charts/AnimatedAmount';
import { CostDonutChart } from './components/charts/CostDonutChart';
import { CostTrendChart } from './components/charts/CostTrendChart';
import { buildCostBreakdown, buildTrendData } from './lib/chartData';
import { analyzeSubscription } from './lib/subscription';

const CASE_A = '首月9.90元，次月起每月29.90元，连续包月。';
const CASE_B = '首月9.90元，次月起自动续费，价格见续费页，赠送价值100元课程。';
const CASE_C = '首月免费，次月起每月20元。';
const CASE_D = '通过小禾的专属链接购买，商品售价299元。';

function ready(analysisMonths: number) {
  const analysis = analyzeSubscription(CASE_A);
  const breakdown = buildCostBreakdown(analysis, analysisMonths);
  if (breakdown.status !== 'ready') throw new Error('expected ready breakdown');
  return breakdown;
}

describe('金额动画', () => {
  it('视觉中间值之外保留最终金额，供辅助技术读取', () => {
    render(<AnimatedAmount cents={33880} testId="amount" />);
    const amount = screen.getByTestId('amount');
    expect(amount).toHaveTextContent('338.80 元');
    expect(amount.querySelector('.sr-only')?.textContent).toBe('338.80 元');
  });
});

describe('环形图', () => {
  it('12 个月总额与首月/后续两个扇区都来自整数分', () => {
    render(<CostDonutChart breakdown={ready(12)} />);
    expect(screen.getByTestId('donut-total')).toHaveTextContent('338.80 元');
    expect(screen.getByTestId('donut-segment-first')).toBeInTheDocument();
    expect(screen.getByTestId('donut-segment-rest')).toBeInTheDocument();
    expect(screen.getByTestId('donut-summary').textContent).toContain('97.1%');
    expect(screen.getByText('查看环形图数据表')).toBeInTheDocument();
    expect(screen.getAllByText('后续 11 个月').length).toBeGreaterThanOrEqual(1);
  });

  it('点击图例把对应费用的原文区间交给上层', () => {
    const onLocate = vi.fn();
    render(<CostDonutChart breakdown={ready(12)} onLocate={onLocate} />);
    const legend = screen.getByTestId('donut-legend-first');
    fireEvent.click(legend);
    expect(onLocate).toHaveBeenCalledTimes(1);
    expect(onLocate.mock.calls[0][0]).toMatchObject({ quote: '9.90元' });
  });

  it('悬停扇区时中心切换为该费用的金额与占比', () => {
    render(<CostDonutChart breakdown={ready(12)} />);
    fireEvent.mouseEnter(screen.getByTestId('donut-segment-rest'));
    const active = screen.getByTestId('donut-active-value');
    expect(active).toHaveTextContent('328.90 元');
    expect(active.parentElement?.textContent).toContain('97.1%');
  });

  it('首月 0 元时只画一个扇区，不人为拆分', () => {
    const analysis = analyzeSubscription(CASE_C);
    const breakdown = buildCostBreakdown(analysis, 12);
    if (breakdown.status !== 'ready') throw new Error('expected ready');
    render(<CostDonutChart breakdown={breakdown} />);
    expect(screen.getByTestId('donut-total')).toHaveTextContent('220.00 元');
    expect(screen.queryByTestId('donut-segment-first')).not.toBeInTheDocument();
    expect(screen.getByTestId('donut-legend-rest')).toBeInTheDocument();
  });
});

describe('趋势图', () => {
  const analysis = analyzeSubscription(CASE_A);
  const trend = buildTrendData(analysis, 12);
  if (!trend) throw new Error('expected trend');

  it('提供滑块、数据表与文字摘要', () => {
    const onChange = vi.fn();
    render(<CostTrendChart trend={trend} onMonthsChange={onChange} />);
    expect(screen.getByTestId('trend-summary').textContent).toContain('338.80 元');
    expect(screen.getByText('查看累计支出数据表')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('trend-slider'), { target: { value: '6' } });
    expect(onChange).toHaveBeenCalledWith(6);
  });

  it('提前取消明确标注为情景假设', () => {
    const partial = buildTrendData(analysis, 6);
    if (!partial) throw new Error('expected trend');
    render(<CostTrendChart trend={partial} onMonthsChange={() => {}} />);
    fireEvent.click(screen.getByTestId('trend-compare'));
    expect(screen.getByTestId('trend-cancel-note').textContent).toContain('材料没写取消条件');
  });
});

describe('报告页图表联动', () => {
  it('案例 A：KPI、环形图、趋势图同时出现，滑块改月数后同步', () => {
    render(<SubscriptionEstimate materialText={CASE_A} />);
    expect(screen.getByTestId('kpi-total')).toHaveTextContent('338.80 元');
    expect(screen.getByTestId('donut-chart')).toBeInTheDocument();
    expect(screen.getByTestId('trend-chart')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('trend-slider'), { target: { value: '6' } });
    expect(screen.getByTestId('estimate-formula').textContent).toBe(
      '9.90 ＋ 29.90 × 5 ＝ 159.40 元',
    );
    expect(screen.getByTestId('kpi-total')).toHaveTextContent('159.40 元');
    const slider = screen.getByTestId('trend-slider') as HTMLInputElement;
    expect(slider.value).toBe('6');
  });

  it('案例 B：不生成金额、比例和趋势，缺口单独说明', () => {
    render(<SubscriptionEstimate materialText={CASE_B} />);
    expect(screen.getByTestId('kpi-total')).toHaveTextContent('暂无法确定');
    expect(screen.getByTestId('estimate-first-month')).toHaveTextContent('首月标价 9.90 元');
    expect(screen.getByTestId('cost-blocked')).toBeInTheDocument();
    expect(screen.queryByTestId('donut-chart')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trend-chart')).not.toBeInTheDocument();
    expect(screen.queryByText(/1109\.90/)).not.toBeInTheDocument();
  });

  it('案例 C：免费首月按 0 元处理，12 个月 220 元', () => {
    render(<SubscriptionEstimate materialText={CASE_C} />);
    expect(screen.getByTestId('kpi-total')).toHaveTextContent('220.00 元');
    expect(screen.getByTestId('estimate-first-month')).toHaveTextContent('0.00 元');
    expect(screen.getByTestId('donut-chart')).toBeInTheDocument();
  });

  it('案例 D：普通一次性消费不渲染订阅卡片', () => {
    const { container } = render(<SubscriptionEstimate materialText={CASE_D} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('donut-chart')).not.toBeInTheDocument();
  });

  it('待核实卡片统计未知项，不把未知写成 0', () => {
    render(<SubscriptionEstimate materialText={CASE_A} />);
    const pending = screen.getByTestId('kpi-pending');
    expect(pending.textContent).toMatch(/\d+ 项/);
    expect(pending.textContent).not.toContain('0 元');
    const grid = screen.getByTestId('kpi-grid');
    expect(within(grid).getByText('预计总支出')).toBeInTheDocument();
  });
});
