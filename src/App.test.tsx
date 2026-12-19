import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { EXAMPLE_MATERIAL } from './data/example';

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  return render(<App />);
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('页面与导航', () => {
  it('首页提供“粘贴文字”“选择截图”和人工示例入口', () => {
    renderAt('/');
    expect(screen.getByRole('link', { name: '粘贴文字' })).toHaveAttribute(
      'href',
      '/workspace?mode=text',
    );
    expect(screen.getByRole('link', { name: '选择截图' })).toHaveAttribute(
      'href',
      '/workspace?mode=image',
    );
    expect(screen.getByRole('link', { name: '查看人工示例' })).toHaveAttribute(
      'href',
      '/report?example=1',
    );
    expect(screen.queryByText(/第三阶段/)).not.toBeInTheDocument();
    expect(screen.queryByText('当前阶段能做什么')).not.toBeInTheDocument();
  });

  it('直接打开空回看页时给出可恢复入口', async () => {
    const user = userEvent.setup();
    renderAt('/report');
    expect(screen.getByRole('heading', { name: '暂无已确认材料' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '回工作台' }));
    expect(window.location.pathname).toBe('/workspace');
  });

  it('未知地址显示 404 与回首页入口', () => {
    renderAt('/nope');
    expect(screen.getByRole('heading', { name: '页面不存在' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '回首页' })).toHaveAttribute('href', '/');
  });
});

describe('文字材料流程', () => {
  it('空白内容被拒绝，有效内容可回看并重新确认', async () => {
    const user = userEvent.setup();
    renderAt('/');
    await user.click(screen.getByRole('link', { name: '粘贴文字' }));
    expect(window.location.pathname).toBe('/workspace');

    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(screen.getByTestId('form-error')).toHaveTextContent('不能为空');
    expect(window.location.pathname).toBe('/workspace');

    const textarea = screen.getByLabelText('材料文字');
    fireEvent.change(textarea, { target: { value: '   ' } });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(screen.getByTestId('form-error')).toHaveTextContent('不能为空');

    fireEvent.change(textarea, { target: { value: '第一版：报名页标价 199 元。' } });
    await user.click(screen.getByRole('button', { name: '确认材料' }));

    expect(window.location.pathname).toBe('/report');
    expect(screen.getByTestId('source-type')).toHaveTextContent('文字材料');
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('第一版：报名页标价 199 元。');
    expect(screen.getByRole('heading', { name: '四类结论' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开始分析' })).toBeInTheDocument();
    expect(screen.queryByText('参与者')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '返回修改' }));
    expect(window.location.pathname).toBe('/workspace');
    const reopened = screen.getByLabelText('材料文字');
    expect(reopened).toHaveValue('第一版：报名页标价 199 元。');

    fireEvent.change(reopened, { target: { value: '第二版：限时价 299 元。' } });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('第二版：限时价 299 元。');
    expect(screen.queryByText('第一版：报名页标价 199 元。')).not.toBeInTheDocument();
  });

  it('确认后修改文字会使确认失效，重新确认只显示新文本', async () => {
    const user = userEvent.setup();
    renderAt('/workspace');
    fireEvent.change(screen.getByLabelText('材料文字'), {
      target: { value: '文本 A：报名 199 元。' },
    });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('文本 A：报名 199 元。');

    await user.click(screen.getByRole('button', { name: '返回修改' }));
    fireEvent.change(screen.getByLabelText('材料文字'), {
      target: { value: '文本 B：报名 299 元。' },
    });

    await user.click(screen.getByRole('link', { name: '材料回看' }));
    expect(screen.getByRole('heading', { name: '暂无已确认材料' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '回工作台' }));
    expect(screen.getByLabelText('材料文字')).toHaveValue('文本 B：报名 299 元。');
    await user.click(screen.getByRole('button', { name: '确认材料' }));

    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('文本 B：报名 299 元。');
    expect(screen.queryByText(/文本 A/)).not.toBeInTheDocument();
  });

  it('仅切换输入标签不会让已确认材料失效', async () => {
    const user = userEvent.setup();
    renderAt('/workspace');
    fireEvent.change(screen.getByLabelText('材料文字'), {
      target: { value: '切换标签前的材料。' },
    });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    await user.click(screen.getByRole('button', { name: '返回修改' }));

    await user.click(screen.getByRole('tab', { name: /截图材料/ }));
    await user.click(screen.getByRole('tab', { name: /文字材料/ }));
    expect(screen.getByLabelText('材料文字')).toHaveValue('切换标签前的材料。');

    await user.click(screen.getByRole('link', { name: '材料回看' }));
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('切换标签前的材料。');
  });

  it('4,000 字符可确认，4,001 字符被拒绝', async () => {
    const user = userEvent.setup();
    renderAt('/workspace');
    const textarea = screen.getByLabelText('材料文字');

    fireEvent.change(textarea, { target: { value: 'a'.repeat(4001) } });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(window.location.pathname).toBe('/workspace');
    expect(screen.getByTestId('form-error')).toHaveTextContent('超出上限 4000 字符');

    fireEvent.change(textarea, { target: { value: 'a'.repeat(4000) } });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(window.location.pathname).toBe('/report');
    expect(screen.getByTestId('confirmed-text').textContent).toHaveLength(4000);
  });

  it('切换模式保留各自草稿，清空会移除两类草稿', async () => {
    const user = userEvent.setup();
    renderAt('/workspace');

    fireEvent.change(screen.getByLabelText('材料文字'), {
      target: { value: '文字草稿：年费 999 元。' },
    });
    await user.click(screen.getByRole('tab', { name: /截图材料/ }));
    fireEvent.change(screen.getByLabelText('补录截图文字（必填）'), {
      target: { value: '截图草稿：首月免费。' },
    });

    await user.click(screen.getByRole('tab', { name: /文字材料/ }));
    expect(screen.getByLabelText('材料文字')).toHaveValue('文字草稿：年费 999 元。');

    await user.click(screen.getByRole('button', { name: '清空全部草稿' }));
    expect(screen.getByLabelText('材料文字')).toHaveValue('');

    await user.click(screen.getByRole('tab', { name: /截图材料/ }));
    expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue('');
    expect(screen.getByText('尚未选择截图。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清空全部草稿' })).toBeDisabled();
  });

  it('清空并开始新案例会同时移除材料与草稿', async () => {
    const user = userEvent.setup();
    renderAt('/workspace');
    fireEvent.change(screen.getByLabelText('材料文字'), {
      target: { value: '待清空的案例材料。' },
    });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('待清空的案例材料。');

    await user.click(screen.getByRole('button', { name: '清空并开始新案例' }));
    expect(window.location.pathname).toBe('/workspace');
    expect(screen.getByLabelText('材料文字')).toHaveValue('');

    await user.click(screen.getByRole('link', { name: '材料回看' }));
    expect(screen.getByRole('heading', { name: '暂无已确认材料' })).toBeInTheDocument();
  });

  it('用户材料不会发起任何网络请求', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const openSpy = vi.spyOn(XMLHttpRequest.prototype, 'open');
    const sendSpy = vi.spyOn(XMLHttpRequest.prototype, 'send');
    const beaconMock = vi.fn();
    Object.defineProperty(navigator, 'sendBeacon', {
      configurable: true,
      value: beaconMock,
    });

    renderAt('/workspace');
    fireEvent.change(screen.getByLabelText('材料文字'), {
      target: { value: '内部核对材料：不会离开本机。' },
    });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(window.location.pathname).toBe('/report');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
    expect(sendSpy).not.toHaveBeenCalled();
    expect(beaconMock).not.toHaveBeenCalled();
  });
});

describe('人工示例', () => {
  it('标注清楚，三个等级可见，引用与原文一致', () => {
    renderAt('/report?example=1');
    expect(screen.getByText('虚构案例 · 人工示例')).toBeInTheDocument();
    expect(screen.getByTestId('example-source')).toHaveTextContent(EXAMPLE_MATERIAL);

    for (const category of ['参与者', '商业模式', '收入来源', '消费者成本']) {
      expect(screen.getByRole('heading', { name: category })).toBeInTheDocument();
    }

    for (const level of ['已证实', '有迹象', '未知']) {
      expect(screen.getAllByText(level).length).toBeGreaterThan(0);
    }

    expect(screen.getByText('专属链接可能用于报名归因，是否分佣待核实')).toBeInTheDocument();
    expect(screen.getByText('材料标价 299 元，试用后费用及是否续费未知')).toBeInTheDocument();
    expect(screen.getAllByText(/原文：“/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/信息缺口：/).length).toBeGreaterThan(0);
  });

  it('示例与用户提交的材料互相独立', async () => {
    const user = userEvent.setup();
    renderAt('/workspace');
    const unique = '只属于我的材料：编号 7788，年费 1999 元。';
    fireEvent.change(screen.getByLabelText('材料文字'), { target: { value: unique } });
    await user.click(screen.getByRole('button', { name: '确认材料' }));

    await user.click(screen.getByRole('link', { name: '查看人工示例' }));
    expect(window.location.pathname + window.location.search).toBe('/report?example=1');
    expect(screen.getByText('虚构案例 · 人工示例')).toBeInTheDocument();
    expect(screen.queryByText(unique)).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: '返回我的材料' }));
    expect(window.location.pathname + window.location.search).toBe('/report');
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent(unique);
  });
});

describe('补充续费条款与本地试算', () => {
  const BASE =
    '轻舟学习会员，首月9.90元。页面标注收款方为轻舟数字服务中心。通过小禾专属链接开通。次月起按月自动续费，价格见续费页。';
  const SUPPLEMENT = '次月起每月29.90元，可随时关闭自动续费。';

  async function confirmBase(user: ReturnType<typeof userEvent.setup>) {
    renderAt('/workspace');
    fireEvent.change(screen.getByLabelText('材料文字'), { target: { value: BASE } });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
  }

  async function addSupplement(user: ReturnType<typeof userEvent.setup>, text: string) {
    fireEvent.change(screen.getByLabelText('补充条款文字'), { target: { value: text } });
    await user.click(screen.getByRole('button', { name: '核对并更新确认稿' }));
  }

  it('补充后形成新确认稿并算清 12 个月，不自动发起分析', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await confirmBase(user);

    expect(screen.getByTestId('estimate-first-month')).toHaveTextContent('首月标价 9.90 元');
    expect(screen.getByTestId('estimate-unavailable')).toBeInTheDocument();

    await addSupplement(user, SUPPLEMENT);

    expect(screen.getByTestId('supplement-text')).toHaveTextContent(SUPPLEMENT);
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent(BASE);
    expect(screen.getByTestId('estimate-total-12')).toHaveTextContent('338.80 元');
    expect(screen.getByTestId('estimate-formula')).toHaveTextContent(
      '9.90 ＋ 29.90 × 11 ＝ 338.80 元',
    );
    expect(screen.getByRole('button', { name: '开始分析' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('修改补充价会作废旧试算并重算为 228.80', async () => {
    const user = userEvent.setup();
    await confirmBase(user);
    await addSupplement(user, SUPPLEMENT);
    expect(screen.getByTestId('estimate-total-12')).toHaveTextContent('338.80 元');

    await addSupplement(user, '次月起每月19.90元，可随时关闭自动续费。');
    expect(screen.getByTestId('estimate-total-12')).toHaveTextContent('228.80 元');
    expect(screen.getByTestId('supplement-text')).toHaveTextContent('19.90');
  });

  it('移除补充条款后恢复“暂时算不出”', async () => {
    const user = userEvent.setup();
    await confirmBase(user);
    await addSupplement(user, SUPPLEMENT);
    expect(screen.getByTestId('estimate-total-12')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '移除补充条款' }));
    expect(screen.queryByTestId('supplement-text')).not.toBeInTheDocument();
    expect(screen.getByTestId('estimate-unavailable')).toHaveTextContent(
      '连续订阅一年的费用暂时算不出',
    );
  });

  it('换稿后补充条款与试算不回填', async () => {
    const user = userEvent.setup();
    await confirmBase(user);
    await addSupplement(user, SUPPLEMENT);

    await user.click(screen.getByRole('button', { name: '返回修改' }));
    fireEvent.change(screen.getByLabelText('材料文字'), {
      target: { value: '全新材料：云朵英语训练营，报名费 899 元。' },
    });
    await user.click(screen.getByRole('button', { name: '确认材料' }));

    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('全新材料');
    expect(screen.queryByTestId('supplement-text')).not.toBeInTheDocument();
    expect(screen.queryByTestId('estimate-panel')).not.toBeInTheDocument();
    expect(screen.getByLabelText('补充条款文字')).toHaveValue('');
  });

  it('补充后超过 4,000 字符会被拒绝', async () => {
    const user = userEvent.setup();
    renderAt('/workspace');
    fireEvent.change(screen.getByLabelText('材料文字'), {
      target: { value: 'a'.repeat(3900) },
    });
    await user.click(screen.getByRole('button', { name: '确认材料' }));

    await addSupplement(user, 'b'.repeat(100));
    expect(screen.getByTestId('supplement-error')).toHaveTextContent('超出 4000 字符上限');
  });

  it('假设价校验失败给出提示，且不会进入发送内容', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        result: {
          sections: ['参与者', '商业模式', '收入来源', '消费者成本'].map((category) => ({
            category,
            statements: [],
          })),
          citations: [],
          meta: { provider: 'fake', model: 'fake', durationMs: 1, generatedAt: '' },
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await confirmBase(user);

    fireEvent.change(screen.getByLabelText('试算假设价（元/月，可选）'), {
      target: { value: 'abc' },
    });
    await addSupplement(user, '次月起按月自动续费，价格见续费页。');
    expect(screen.getByTestId('supplement-error')).toHaveTextContent('试算假设价需为数字');

    fireEvent.change(screen.getByLabelText('试算假设价（元/月，可选）'), {
      target: { value: '19.90' },
    });
    await addSupplement(user, '次月起按月自动续费，价格见续费页。');
    expect(screen.getByTestId('estimate-assumption')).toHaveTextContent('用户假设');
    expect(screen.getByTestId('estimate-total-12')).toHaveTextContent('228.80 元');

    await user.click(screen.getByRole('button', { name: '开始分析' }));
    await user.click(screen.getByRole('button', { name: '确认并发送' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.material).toBe(`${BASE}\n次月起按月自动续费，价格见续费页。`);
    expect(body.material).not.toContain('19.90');
  });
});
