import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalysisPanel } from './components/AnalysisPanel';
import type { AnalysisResult } from './lib/analysis';

const MATERIAL = '星芽训练营，报名页标价 299 元。通过阿禾专属链接报名。';

function mockResponse(status: number, payload: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

function validResult(): AnalysisResult {
  return {
    citations: [
      { id: 'E1', quote: '报名页标价 299 元。', start: 5, end: 16 },
      { id: 'E2', quote: '通过阿禾专属链接报名。', start: 17, end: 28 },
    ],
    sections: [
      {
        category: '参与者',
        statements: [
          {
            id: '1-1',
            level: 'confirmed',
            claim: '星芽训练营是收费主体。',
            basis: '报名页直接标价。',
            citationIds: ['E1'],
            gap: '',
          },
        ],
      },
      {
        category: '商业模式',
        statements: [
          {
            id: '2-1',
            level: 'signal',
            claim: '专属链接可能用于报名归因。',
            basis: '链接带有人名标记。',
            citationIds: ['E2'],
            gap: '',
          },
        ],
      },
      {
        category: '收入来源',
        statements: [
          {
            id: '3-1',
            level: 'unknown',
            claim: '是否分佣未知。',
            basis: '材料没有分佣说明。',
            citationIds: [],
            gap: '缺少结算或分佣条款。',
          },
        ],
      },
      {
        category: '消费者成本',
        statements: [
          {
            id: '4-1',
            level: 'confirmed',
            claim: '明示支出为 299 元。',
            basis: '报名页写有价格。',
            citationIds: ['E1'],
            gap: '',
          },
        ],
      },
    ],
    meta: { provider: 'fake', model: 'fake-model', durationMs: 1200, generatedAt: '2026-12-12T00:00:00.000Z' },
  };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function startWithConsent(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '开始分析' }));
  await user.click(screen.getByRole('button', { name: '确认并发送' }));
}

describe('AnalysisPanel', () => {
  it('首次发送前说明，用户确认后才请求，成功后展示四类与引用', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(mockResponse(200, { result: validResult() }));
    const { container } = render(<AnalysisPanel materialText={MATERIAL} sourceType="text" />);

    await user.click(screen.getByRole('button', { name: '开始分析' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText('首次分析前请确认')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${MATERIAL.length} 字符`))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '确认并发送' }));
    expect(await screen.findByText('星芽训练营是收费主体。')).toBeInTheDocument();

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toEqual({ material: MATERIAL, sourceType: 'text' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/analyze');

    for (const category of ['参与者', '商业模式', '收入来源', '消费者成本']) {
      expect(screen.getByRole('heading', { name: category })).toBeInTheDocument();
    }
    expect(screen.getAllByText('已证实').length).toBeGreaterThan(0);
    expect(screen.getAllByText('有迹象').length).toBeGreaterThan(0);
    expect(screen.getAllByText('未知').length).toBeGreaterThan(0);

    const summary = container.querySelector('summary');
    expect(summary).not.toBeNull();
    fireEvent.click(summary as Element);
    expect(screen.getAllByText('原文：“报名页标价 299 元。”').length).toBeGreaterThan(0);
    expect(screen.getAllByText('字符区间 5–16（0 起算，不含末端）').length).toBeGreaterThan(0);
    expect(screen.getByText('信息缺口：缺少结算或分佣条款。')).toBeInTheDocument();
  });

  it('服务端未配置模型时给出 503 说明与重试', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      mockResponse(503, {
        error: { kind: 'not-configured', message: '服务端尚未配置模型凭据' },
      }),
    );
    render(<AnalysisPanel materialText={MATERIAL} sourceType="text" />);
    await startWithConsent(user);

    const error = await screen.findByTestId('analysis-error');
    expect(error).toHaveTextContent('服务端尚未配置模型凭据');
    expect(error).toHaveTextContent('WHOPROFITS_LLM_API_KEY');
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
    expect(screen.queryByText('参与者')).not.toBeInTheDocument();
  });

  it('限流与上游失败给出可重试提示', async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(
        mockResponse(429, { error: { kind: 'rate-limit', message: '模型服务限流，请稍后重试' } }),
      )
      .mockResolvedValueOnce(
        mockResponse(502, { error: { kind: 'upstream', message: '上游模型异常' } }),
      );
    render(<AnalysisPanel materialText={MATERIAL} sourceType="text" />);
    await startWithConsent(user);
    expect(await screen.findByTestId('analysis-error')).toHaveTextContent('限流');

    await user.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() =>
      expect(screen.getByTestId('analysis-error')).toHaveTextContent('上游模型异常'),
    );
  });

  it('引用校验失败时不展示任何结论', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      mockResponse(502, {
        error: { kind: 'invalid-output', message: '引用 E1 不是确认稿的连续原文' },
      }),
    );
    render(<AnalysisPanel materialText={MATERIAL} sourceType="text" />);
    await startWithConsent(user);

    expect(await screen.findByTestId('analysis-error')).toHaveTextContent('不是确认稿的连续原文');
    expect(screen.getByTestId('analysis-error')).toHaveTextContent('没有把无依据结论写入页面');
    expect(screen.queryByText('星芽训练营是收费主体。')).not.toBeInTheDocument();
  });

  it('确认稿变化会作废旧请求，旧结果不会覆盖新状态', async () => {
    const user = userEvent.setup();
    let resolveFirst: (value: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => {
        resolveFirst = resolve;
      }),
    );
    const { rerender } = render(<AnalysisPanel materialText={MATERIAL} sourceType="text" />);
    await startWithConsent(user);
    expect(screen.getByRole('status')).toHaveTextContent('正在分析并校验引用');

    rerender(<AnalysisPanel materialText="完全不同的新材料。" sourceType="text" />);
    await waitFor(() => expect(screen.getByRole('button', { name: '开始分析' })).toBeInTheDocument());

    resolveFirst(mockResponse(200, { result: validResult() }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('星芽训练营是收费主体。')).not.toBeInTheDocument();
  });

  it('网络失败与取消分析可恢复到可重试状态', async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<AnalysisPanel materialText={MATERIAL} sourceType="text" />);
    await startWithConsent(user);
    expect(await screen.findByTestId('analysis-error')).toHaveTextContent('无法连接分析服务');

    fetchMock.mockImplementationOnce(
      (_url, options: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        }),
    );
    await user.click(screen.getByRole('button', { name: '重试' }));
    await user.click(screen.getByRole('button', { name: '取消分析' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '开始分析' })).toBeInTheDocument(),
    );
    expect(screen.getByTestId('analysis-cancelled')).toHaveTextContent('已停止等待');
    expect(screen.getByTestId('analysis-cancelled')).toHaveTextContent('无法确认');
    expect(screen.queryByTestId('analysis-error')).not.toBeInTheDocument();
  });

  it('自动复核降级后只展示保守表述与查证问题', async () => {
    const user = userEvent.setup();
    const result = validResult();
    result.audit = { adjusted: 1, ok: 3 };
    result.sections[2].statements = [
      {
        id: '3-1',
        level: 'unknown',
        claim: '佣金比例与实际到账情况未知',
        basis: '自动复核：确认稿没有写明该完成动作，比例缺少依据。',
        citationIds: ['E2'],
        gap: '确认稿只出现专属链接，没有佣金比例或结算凭证。',
        factType: 'commission-settlement',
        question: '是否有推广协议、结算单或收款记录？',
        audit: { status: 'adjusted', reasons: ['确认稿没有写明该完成动作'] },
      },
    ];
    fetchMock.mockResolvedValueOnce(mockResponse(200, { result }));
    const { container } = render(<AnalysisPanel materialText={MATERIAL} sourceType="text" />);

    await startWithConsent(user);

    expect(await screen.findByTestId('audit-adjusted')).toHaveTextContent('自动复核调整 1 条');
    expect(screen.getByText('佣金比例与实际到账情况未知')).toBeInTheDocument();
    expect(screen.queryByText(/20%/)).not.toBeInTheDocument();

    fireEvent.click(container.querySelectorAll('summary.statement__summary')[2]);
    expect(await screen.findByText(/已按保守表述调整/)).toBeInTheDocument();
    expect(screen.getByText('事实类型：实际到账')).toBeInTheDocument();
    expect(screen.getByText('建议查证：是否有推广协议、结算单或收款记录？')).toBeInTheDocument();
  });

  it('多处命中时标记无法唯一定位，并可用键盘选择候选位置', async () => {
    const user = userEvent.setup();
    const text = '基础版每月29.90元，升级版每月29.90元。';
    const result = validResult();
    result.citations = [
      {
        id: 'E1',
        quote: '每月29.90元',
        start: 3,
        end: 9,
        ambiguous: true,
        candidates: [
          { start: 3, end: 9 },
          { start: 16, end: 22 },
        ],
      },
    ];
    result.sections = result.sections.map((section) => ({
      ...section,
      statements: section.statements.map((statement) => ({ ...statement, citationIds: ['E1'] })),
    }));
    const onHighlight = vi.fn();
    fetchMock.mockResolvedValueOnce(mockResponse(200, { result }));
    const { container } = render(
      <AnalysisPanel materialText={text} sourceType="text" onHighlight={onHighlight} />,
    );

    await startWithConsent(user);
    fireEvent.click(container.querySelectorAll('summary.statement__summary')[0]);

    expect(
      screen.getAllByText('该原文在确认稿中出现多次，无法唯一定位').length,
    ).toBeGreaterThan(0);

    const candidate = screen.getAllByRole('button', { name: '字符区间 16–22' })[0];
    candidate.focus();
    expect(candidate).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onHighlight).toHaveBeenCalledWith({ start: 16, end: 22, id: 'E1' });
  });
});
