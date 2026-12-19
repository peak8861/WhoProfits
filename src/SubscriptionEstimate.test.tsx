import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionEstimate } from './components/SubscriptionEstimate';

const MATERIAL_A =
  '轻舟学习会员，首月9.90元。页面标注收款方为轻舟数字服务中心。通过小禾专属链接开通。次月起按月自动续费，价格见续费页。';
const MATERIAL_B = '次月起每月29.90元，可随时关闭自动续费。';

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SubscriptionEstimate', () => {
  it('只有首月价时显示首月标价与“暂时算不出”，并给出可复制问题', () => {
    render(<SubscriptionEstimate materialText={MATERIAL_A} />);

    expect(screen.getByTestId('estimate-first-month').textContent).toContain('首月标价 9.90 元');
    expect(screen.getByTestId('estimate-unavailable').textContent).toContain(
      '连续订阅一年的费用暂时算不出',
    );
    expect(screen.getByTestId('estimate-missing').textContent).toContain('次月');
    expect(screen.getAllByRole('button', { name: '复制问题' })).toHaveLength(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('补充续费价后同时显示 9.90 / 69.70 / 338.80，切换月数不发请求', () => {
    render(<SubscriptionEstimate materialText={`${MATERIAL_A}\n${MATERIAL_B}`} />);

    expect(screen.getByTestId('estimate-total-1').textContent).toBe('9.90 元');
    expect(screen.getByTestId('estimate-total-3').textContent).toBe('69.70 元');
    expect(screen.getByTestId('estimate-total-12').textContent).toBe('338.80 元');
    expect(screen.getByTestId('estimate-formula').textContent).toBe(
      '9.90 ＋ 29.90 × 11 ＝ 338.80 元',
    );
    expect(screen.getByTestId('estimate-remaining').textContent).toContain('后 11 个月合计 328.90 元');

    fireEvent.click(screen.getByTestId('estimate-option-3'));
    expect(screen.getByTestId('estimate-formula').textContent).toBe(
      '9.90 ＋ 29.90 × 2 ＝ 69.70 元',
    );
    expect(screen.getByTestId('estimate-remaining').textContent).toContain('后 2 个月合计 59.80 元');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('金额可定位到原文切片', () => {
    const onHighlight = vi.fn();
    render(
      <SubscriptionEstimate
        materialText={`${MATERIAL_A}\n${MATERIAL_B}`}
        onHighlight={onHighlight}
      />,
    );

    const firstPrice = screen.getByTestId('estimate-first-month');
    fireEvent.click(within(firstPrice).getByRole('button', { name: '定位原文' }));

    expect(onHighlight).toHaveBeenCalledWith(
      expect.objectContaining({ start: MATERIAL_A.indexOf('9.90元'), id: 'estimate-first-month' }),
    );
  });

  it('用户假设价标为“用户假设”，并说明不会随分析发送', () => {
    render(
      <SubscriptionEstimate
        materialText={`${MATERIAL_A}\n次月起按月自动续费，价格见续费页。`}
        assumption="19.90"
      />,
    );

    expect(screen.getByTestId('estimate-assumption').textContent).toContain('用户假设');
    expect(screen.getByTestId('assumption-note').textContent).toContain('不会随分析发送给模型');
    expect(screen.getByTestId('estimate-total-12').textContent).toBe('228.80 元');
  });

  it('不支持的结构直接说明原因，不出现月费试算按钮', () => {
    render(
      <SubscriptionEstimate
        materialText={`${MATERIAL_A}\n次月起每月29.90元，年付可享优惠。`}
      />,
    );

    expect(screen.getByTestId('estimate-unsupported').textContent).toContain('年付');
    expect(screen.queryByTestId('estimate-option-12')).not.toBeInTheDocument();
  });

  it('普通课程报名材料不渲染月费卡', () => {
    const { container } = render(
      <SubscriptionEstimate materialText="云朵英语训练营，报名费 899 元，课程有效期 90 天。通过阿禾专属链接报名。" />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('estimate-panel')).not.toBeInTheDocument();
  });

  it('复制成功与失败都有明确反馈，失败时可手动选择', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    render(<SubscriptionEstimate materialText={MATERIAL_A} />);

    fireEvent.click(screen.getAllByRole('button', { name: '复制问题' })[0]);
    expect(await screen.findByTestId('copy-status')).toHaveTextContent('已复制');
    expect(writeText).toHaveBeenCalledWith('次月起每月多少钱？');

    writeText.mockRejectedValueOnce(new Error('denied'));
    fireEvent.click(screen.getAllByRole('button', { name: '复制问题' })[1]);
    expect(await screen.findByTestId('copy-status')).toHaveTextContent(
      '复制失败，请手动选择上面的问题文字',
    );

    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  });
});
