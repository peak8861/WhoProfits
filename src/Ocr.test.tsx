import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { recognizeImage } from './ocr/recognize';
import type { OcrOutcome } from './ocr/recognize';

vi.mock('./ocr/recognize', () => ({
  recognizeImage: vi.fn(),
}));

const recognizeMock = vi.mocked(recognizeImage);

class MockImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 1200;
  naturalHeight = 800;

  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

let urlCounter = 0;

beforeAll(() => {
  vi.stubGlobal('Image', MockImage);
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn(() => `blob:ocr-${++urlCounter}`),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
});

beforeEach(() => {
  recognizeMock.mockReset();
  window.history.replaceState(null, '', '/workspace');
});

function pngFile(name: string) {
  return new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
}

async function openImageTab(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(screen.getByRole('tab', { name: /截图材料/ }));
}

async function upload(user: ReturnType<typeof userEvent.setup>, name: string, inputLabel = '选择截图') {
  await user.upload(screen.getByLabelText(inputLabel), pngFile(name));
  await screen.findByAltText(`已选择的截图：${name}`);
}

describe('浏览器端 OCR 与校对', () => {
  it('识别成功后填入补录框，可编辑并作为确认材料', async () => {
    const user = userEvent.setup();
    await openImageTab(user);
    await upload(user, 'clear.png');

    recognizeMock.mockImplementationOnce(async (_file, options) => {
      options?.onProgress?.({ phase: 'recognizing', progress: 0.6, message: '正在识别文字' });
      return { ok: true, text: '限时价 299 元\n免费试用 7 天' };
    });

    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByTestId('ocr-status')).toHaveTextContent('识别完成'),
    );
    expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue(
      '限时价 299 元\n免费试用 7 天',
    );
    expect(screen.getByTestId('ocr-result')).toHaveTextContent('识别文本');

    const textarea = screen.getByLabelText('补录截图文字（必填）');
    fireEvent.change(textarea, {
      target: { value: '限时价 299 元，免费试用 7 天（人工校对）。' },
    });
    await user.click(screen.getByRole('button', { name: '确认材料' }));

    expect(screen.getByTestId('confirmed-text')).toHaveTextContent(
      '限时价 299 元，免费试用 7 天（人工校对）。',
    );
    expect(screen.getByAltText('本次提交的截图：clear.png')).toBeInTheDocument();
  });

  it('用户已编辑补录文字时，识别结果不会覆盖', async () => {
    const user = userEvent.setup();
    await openImageTab(user);
    await upload(user, 'edited.png');

    const textarea = screen.getByLabelText('补录截图文字（必填）');
    fireEvent.change(textarea, { target: { value: '我自己写的文字。' } });

    recognizeMock.mockImplementationOnce(async () => ({
      ok: true,
      text: 'OCR 识别出的另一段文字。',
    }));
    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByTestId('ocr-status')).toHaveTextContent('识别完成'),
    );

    expect(textarea).toHaveValue('我自己写的文字。');
    expect(screen.getByText(/结果未被覆盖/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '用识别结果替换补录文字' }));
    expect(textarea).toHaveValue('OCR 识别出的另一段文字。');
  });

  it('换图后旧识别任务不会回填', async () => {
    const user = userEvent.setup();
    await openImageTab(user);
    await upload(user, 'first.png');

    let resolveFirst: (value: OcrOutcome) => void = () => undefined;
    recognizeMock.mockImplementationOnce(
      (_file, options) =>
        new Promise<OcrOutcome>((resolve) => {
          options?.onProgress?.({ phase: 'recognizing', progress: 0.4, message: '正在识别文字' });
          resolveFirst = resolve;
        }),
    );

    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByTestId('ocr-status')).toHaveTextContent('正在识别文字'),
    );

    await upload(user, 'second.webp', '替换截图');
    expect(recognizeMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(screen.getByTestId('ocr-status')).toHaveTextContent('尚未识别');

    resolveFirst({ ok: true, text: '第一张图才有的文字 A' });
    await waitFor(() =>
      expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue(''),
    );

    recognizeMock.mockImplementationOnce(async () => ({
      ok: true,
      text: '第二张图的文字 B',
    }));
    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue('第二张图的文字 B'),
    );
  });

  it('识别失败后可重试恢复', async () => {
    const user = userEvent.setup();
    await openImageTab(user);
    await upload(user, 'retry.png');

    recognizeMock.mockImplementationOnce(async () => ({
      ok: false,
      cancelled: false,
      message: '语言包加载失败（chi_sim.traineddata 404）',
    }));
    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByTestId('ocr-status')).toHaveTextContent('识别失败'),
    );
    expect(screen.getByTestId('ocr-status')).toHaveTextContent('语言包加载失败');
    expect(screen.getByTestId('ocr-start')).toHaveTextContent('重新识别');

    recognizeMock.mockImplementationOnce(async () => ({ ok: true, text: '重试成功的文字' }));
    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue('重试成功的文字'),
    );
  });

  it('识别结果空白时提示重试或手动补录', async () => {
    const user = userEvent.setup();
    await openImageTab(user);
    await upload(user, 'blank.png');

    recognizeMock.mockImplementationOnce(async () => ({ ok: true, text: '   ' }));
    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByTestId('ocr-status')).toHaveTextContent('未识别到文字'),
    );
    expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue('');

    fireEvent.change(screen.getByLabelText('补录截图文字（必填）'), {
      target: { value: '手动补录的文字。' },
    });
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('手动补录的文字。');
  });

  it('移除截图或清空草稿后旧识别结果不会回填', async () => {
    const user = userEvent.setup();
    await openImageTab(user);
    await upload(user, 'pending.png');

    let resolvePending: (value: OcrOutcome) => void = () => undefined;
    recognizeMock.mockImplementationOnce(
      (_file, options) =>
        new Promise<OcrOutcome>((resolve) => {
          options?.onProgress?.({ phase: 'recognizing', progress: 0.2, message: '正在识别文字' });
          resolvePending = resolve;
        }),
    );
    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByTestId('ocr-status')).toHaveTextContent('正在识别文字'),
    );

    await user.click(screen.getByRole('button', { name: '移除截图' }));
    resolvePending({ ok: true, text: '移除后返回的文字' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue('');
    expect(screen.queryByText('移除后返回的文字')).not.toBeInTheDocument();

    await upload(user, 'pending2.png');
    recognizeMock.mockImplementationOnce(
      (_file, options) =>
        new Promise<OcrOutcome>((resolve) => {
          options?.onProgress?.({ phase: 'recognizing', progress: 0.5, message: '正在识别文字' });
          resolvePending = resolve;
        }),
    );
    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByTestId('ocr-status')).toHaveTextContent('正在识别文字'),
    );
    await user.click(screen.getByRole('button', { name: '清空全部草稿' }));
    resolvePending({ ok: true, text: '清空后返回的文字' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue('');
    expect(screen.queryByText('清空后返回的文字')).not.toBeInTheDocument();
  });

  it('离开工作台后旧任务结果不会回填', async () => {
    const user = userEvent.setup();
    await openImageTab(user);
    await upload(user, 'leave.png');

    let resolvePending: (value: OcrOutcome) => void = () => undefined;
    recognizeMock.mockImplementationOnce(
      (_file, options) =>
        new Promise<OcrOutcome>((resolve) => {
          options?.onProgress?.({ phase: 'recognizing', progress: 0.3, message: '正在识别文字' });
          resolvePending = resolve;
        }),
    );
    await user.click(screen.getByTestId('ocr-start'));
    await waitFor(() =>
      expect(screen.getByTestId('ocr-status')).toHaveTextContent('正在识别文字'),
    );

    await user.click(screen.getByRole('link', { name: '材料回看' }));
    expect(screen.getByRole('heading', { name: '暂无已确认材料' })).toBeInTheDocument();
    resolvePending({ ok: true, text: '离开后才返回的文字' });
    await new Promise((resolve) => setTimeout(resolve, 0));

    await user.click(screen.getByRole('link', { name: '工作台' }));
    expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue('');
    expect(screen.queryByText('离开后才返回的文字')).not.toBeInTheDocument();
  });
});
