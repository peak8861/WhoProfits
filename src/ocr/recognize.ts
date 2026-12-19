import { createWorker, OEM, type Worker } from 'tesseract.js';

const BASE = import.meta.env.BASE_URL;

/** OCR 资源来源与加载方式：全部随应用本地分发，识别在浏览器内完成。 */
export const OCR_ENGINE_INFO = {
  engine: 'tesseract.js 7.0.0（WASM）',
  model: 'chi_sim · tessdata_fast',
  loadingLabel: '本地静态资源，随应用分发，截图只在浏览器内处理',
  resources: [
    { label: '识别 Worker', path: `${BASE}ocr/worker.min.js`, from: 'npm tesseract.js@7.0.0' },
    {
      label: 'WASM 核心',
      path: `${BASE}ocr/core/tesseract-core-simd-lstm.wasm.js`,
      from: 'npm tesseract.js-core（按浏览器能力选择 simd / relaxedsimd / 基础版）',
    },
    {
      label: '中文语言包',
      path: `${BASE}ocr/lang/chi_sim.traineddata.gz`,
      from: 'tesseract-ocr/tessdata_fast（chi_sim.traineddata，1.64 MiB gzip）',
    },
  ],
};

export type OcrLoadingStatus = 'loading' | 'recognizing';

export type OcrProgress = {
  phase: OcrLoadingStatus;
  progress: number;
  message: string;
};

export type OcrOutcome =
  | { ok: true; text: string }
  | { ok: false; cancelled: true; message: string }
  | { ok: false; cancelled: false; message: string };

const STATUS_LABELS: Record<string, string> = {
  'loading tesseract core': '正在加载 OCR 引擎（WASM）',
  'initializing tesseract': '正在初始化 OCR 引擎',
  'loading language traineddata': '正在加载中文语言包',
  'initializing api': '正在初始化识别接口',
  'recognizing text': '正在识别文字',
};

function describeStatus(status: string): string {
  return STATUS_LABELS[status] ?? '正在准备识别';
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return 'OCR 识别失败';
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * 对单张图片执行一次中文 OCR。
 * 每次识别使用独立 Worker，结束或取消时立即 terminate，避免旧任务继续占用资源。
 */
export async function recognizeImage(
  file: File,
  options: {
    onProgress?: (progress: OcrProgress) => void;
    signal?: AbortSignal;
  } = {},
): Promise<OcrOutcome> {
  const { onProgress, signal } = options;
  let worker: Worker | null = null;
  let workerPromise: Promise<Worker> | null = null;
  let cancelled = false;

  const cancel = () => {
    cancelled = true;
    if (worker) {
      void worker.terminate().catch(() => undefined);
      worker = null;
    }
  };

  if (signal) {
    if (signal.aborted) {
      return { ok: false, cancelled: true, message: '识别已取消' };
    }
    signal.addEventListener('abort', cancel);
  }

  // Worker 内部的资源加载错误不会让 createWorker 稳定 reject，这里用 errorHandler 主动失败
  let notifyResourceError: ((error: Error) => void) | null = null;
  const resourceError = new Promise<never>((_, reject) => {
    notifyResourceError = reject;
  });
  resourceError.catch(() => undefined);

  try {
    workerPromise = createWorker('chi_sim', OEM.LSTM_ONLY, {
      workerPath: `${BASE}ocr/worker.min.js`,
      corePath: `${BASE}ocr/core`,
      langPath: `${BASE}ocr/lang`,
      // 不把语言包写入 IndexedDB / 浏览器缓存，保持“材料只在内存中”的一致性
      cacheMethod: 'none',
      errorHandler: (error) => {
        const message = typeof error === 'string' ? error : error?.message;
        notifyResourceError?.(new Error(message || 'OCR 资源加载失败'));
      },
      logger: (message) => {
        if (cancelled || !onProgress) return;
        const status = String(message.status ?? '');
        const isRecognizing = status === 'recognizing text';
        onProgress({
          phase: isRecognizing ? 'recognizing' : 'loading',
          progress: typeof message.progress === 'number' ? message.progress : 0,
          message: describeStatus(status),
        });
      },
    });

    worker = await withTimeout(
      Promise.race([workerPromise, resourceError]),
      60000,
      'OCR 引擎或中文语言包加载超时（60 秒）',
    );

    if (cancelled || signal?.aborted) {
      return { ok: false, cancelled: true, message: '识别已取消' };
    }

    const result = await withTimeout(
      worker.recognize(file),
      120000,
      '识别超时（120 秒）',
    );
    if (cancelled || signal?.aborted) {
      return { ok: false, cancelled: true, message: '识别已取消' };
    }

    return { ok: true, text: result.data.text.trim() };
  } catch (error) {
    if (cancelled || signal?.aborted) {
      return { ok: false, cancelled: true, message: '识别已取消' };
    }
    const message = toErrorMessage(error);
    if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(message)) {
      return {
        ok: false,
        cancelled: false,
        message: 'OCR 资源加载失败（Worker、WASM 核心或中文语言包未能加载）。',
      };
    }
    return { ok: false, cancelled: false, message };
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Worker 可能已被取消流程终止
      }
    } else if (workerPromise) {
      // 资源加载失败时 createWorker 仍在后台重试，待其返回后立即终止
      void workerPromise.then((lateWorker) => lateWorker.terminate()).catch(() => undefined);
    }
  }
}
