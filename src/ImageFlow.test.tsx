import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { IMAGE_MAX_BYTES } from './lib/image';

let shouldFailDecode = false;
let urlCounter = 0;

class MockImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 1200;
  naturalHeight = 800;

  set src(_value: string) {
    queueMicrotask(() => {
      if (shouldFailDecode) {
        this.onerror?.();
      } else {
        this.onload?.();
      }
    });
  }
}

const createObjectURL = vi.fn((_blob: Blob) => `blob:mock-${++urlCounter}`);
const revokeObjectURL = vi.fn();

beforeAll(() => {
  vi.stubGlobal('Image', MockImage);
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revokeObjectURL,
  });
});

beforeEach(() => {
  shouldFailDecode = false;
  window.history.replaceState(null, '', '/workspace');
});

function renderWorkspace() {
  return render(<App />);
}

async function openImageTab(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('tab', { name: /截图材料/ }));
}

function selectFile(file: File) {
  const input = document.getElementById('shot-input') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  fireEvent.change(input);
}

describe('截图材料流程', () => {
  it('选择截图后必须补录有效文字才能确认', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await openImageTab(user);

    await user.upload(
      screen.getByLabelText('选择截图'),
      new File([new Uint8Array([137, 80, 78, 71])], 'first.png', { type: 'image/png' }),
    );

    const preview = await screen.findByAltText('已选择的截图：first.png');
    expect(preview).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(window.location.pathname).toBe('/workspace');
    expect(screen.getByTestId('form-error')).toHaveTextContent('请补录截图中的关键文字');

    await user.type(
      screen.getByLabelText('补录截图文字（必填）'),
      '截图显示：限时价 299 元。',
    );
    await user.click(screen.getByRole('button', { name: '确认材料' }));

    expect(window.location.pathname).toBe('/report');
    expect(screen.getByTestId('source-type')).toHaveTextContent('截图材料（已确认文字）');
    expect(screen.getByAltText('本次提交的截图：first.png')).toBeInTheDocument();
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('截图显示：限时价 299 元。');
  });

  it('替换已确认截图会使确认失效，重新确认只显示新截图', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await openImageTab(user);

    await user.upload(
      screen.getByLabelText('选择截图'),
      new File([new Uint8Array([1, 1, 1])], 'a.png', { type: 'image/png' }),
    );
    await screen.findByAltText('已选择的截图：a.png');
    await user.type(screen.getByLabelText('补录截图文字（必填）'), '截图 A 的文字：199 元。');
    await user.click(screen.getByRole('button', { name: '确认材料' }));

    const confirmedSrc = screen
      .getByAltText('本次提交的截图：a.png')
      .getAttribute('src');
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('截图 A 的文字：199 元。');

    await user.click(screen.getByRole('button', { name: '返回修改' }));
    await user.upload(
      screen.getByLabelText('替换截图'),
      new File([new Uint8Array([2, 2, 2])], 'b.webp', { type: 'image/webp' }),
    );
    await screen.findByAltText('已选择的截图：b.webp');
    expect(revokeObjectURL).toHaveBeenCalledWith(confirmedSrc);

    await user.click(screen.getByRole('link', { name: '材料回看' }));
    expect(screen.getByRole('heading', { name: '暂无已确认材料' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '回工作台' }));
    expect(screen.getByLabelText('补录截图文字（必填）')).toHaveValue('截图 A 的文字：199 元。');
    await user.clear(screen.getByLabelText('补录截图文字（必填）'));
    await user.type(screen.getByLabelText('补录截图文字（必填）'), '截图 B 的文字：299 元。');
    await user.click(screen.getByRole('button', { name: '确认材料' }));

    expect(screen.getByAltText('本次提交的截图：b.webp')).toBeInTheDocument();
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('截图 B 的文字：299 元。');
    expect(screen.queryByText(/截图 A 的文字/)).not.toBeInTheDocument();

    // 修改补录同样会让确认失效
    await user.click(screen.getByRole('button', { name: '返回修改' }));
    await user.type(screen.getByLabelText('补录截图文字（必填）'), '（修订）');
    await user.click(screen.getByRole('link', { name: '材料回看' }));
    expect(screen.getByRole('heading', { name: '暂无已确认材料' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '回工作台' }));
    await user.click(screen.getByRole('button', { name: '确认材料' }));
    expect(screen.getByTestId('confirmed-text')).toHaveTextContent('截图 B 的文字：299 元。（修订）');

    // 移除已确认截图后进入空态
    await user.click(screen.getByRole('button', { name: '返回修改' }));
    await user.click(screen.getByRole('button', { name: '移除截图' }));
    await user.click(screen.getByRole('link', { name: '材料回看' }));
    expect(screen.getByRole('heading', { name: '暂无已确认材料' })).toBeInTheDocument();
  });

  it('替换与移除截图会释放上一个对象 URL', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await openImageTab(user);

    await user.upload(
      screen.getByLabelText('选择截图'),
      new File([new Uint8Array([1, 2, 3])], 'one.png', { type: 'image/png' }),
    );
    const firstImg = await screen.findByAltText('已选择的截图：one.png');
    const firstSrc = firstImg.getAttribute('src');

    await user.upload(
      screen.getByLabelText('替换截图'),
      new File([new Uint8Array([4, 5, 6])], 'two.webp', { type: 'image/webp' }),
    );
    const secondImg = await screen.findByAltText('已选择的截图：two.webp');
    const secondSrc = secondImg.getAttribute('src');
    expect(revokeObjectURL).toHaveBeenCalledWith(firstSrc);

    await user.click(screen.getByRole('button', { name: '移除截图' }));
    expect(screen.queryByAltText(/已选择的截图/)).not.toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledWith(secondSrc);
  });

  it('拒绝类型错误的文件', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await openImageTab(user);

    selectFile(new File([new Uint8Array([1])], 'anim.gif', { type: 'image/gif' }));
    expect(await screen.findByTestId('image-error')).toHaveTextContent('不支持的文件类型');
  });

  it('拒绝超过 5 MiB 的文件', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await openImageTab(user);

    selectFile(
      new File([new Uint8Array(IMAGE_MAX_BYTES + 1)], 'huge.png', { type: 'image/png' }),
    );
    expect(await screen.findByTestId('image-error')).toHaveTextContent('超过 5 MiB 上限');
  });

  it('拒绝无法解码的损坏图片', async () => {
    const user = userEvent.setup();
    shouldFailDecode = true;
    renderWorkspace();
    await openImageTab(user);

    await user.upload(
      screen.getByLabelText('选择截图'),
      new File([new Uint8Array([0, 1, 2])], 'broken.png', { type: 'image/png' }),
    );
    expect(await screen.findByTestId('image-error')).toHaveTextContent('无法解码');
    expect(screen.queryByAltText(/已选择的截图/)).not.toBeInTheDocument();
  });
});
