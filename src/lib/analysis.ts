export type AnalysisLevel = 'confirmed' | 'signal' | 'unknown';

export type Citation = {
  id: string;
  quote: string;
  start: number;
  end: number;
  /** 同一原文在确认稿中出现多次、模型又没给位置时为 true */
  ambiguous?: boolean;
  candidates?: { start: number; end: number }[];
};

export type FactType =
  | 'price'
  | 'payment'
  | 'commission-agreement'
  | 'commission-settlement'
  | 'refund-promise'
  | 'refund-actual'
  | 'action'
  | 'other';

export type AnalysisStatement = {
  id: string;
  level: AnalysisLevel;
  claim: string;
  basis: string;
  citationIds: string[];
  gap: string;
  factType?: FactType;
  question?: string;
  audit?: { status: 'ok' | 'adjusted'; reasons: string[] };
  conflictQuotes?: { quote: string; start: number; end: number }[];
};

export type AnalysisSection = {
  category: string;
  statements: AnalysisStatement[];
};

export type AnalysisResult = {
  sections: AnalysisSection[];
  citations: Citation[];
  audit?: { adjusted: number; ok: number };
  meta: {
    provider: string;
    model: string;
    durationMs: number;
    generatedAt: string;
  };
};

export type AnalysisFailureKind =
  | 'not-configured'
  | 'rate-limit'
  | 'timeout'
  | 'invalid-output'
  | 'upstream'
  | 'network'
  | 'bad-request'
  | 'cancelled';

export type AnalysisFailure = {
  kind: AnalysisFailureKind;
  message: string;
};

export class AnalysisRequestError extends Error {
  kind: AnalysisFailureKind;

  constructor(kind: AnalysisFailureKind, message: string) {
    super(message);
    this.name = 'AnalysisRequestError';
    this.kind = kind;
  }
}

const TIMEOUT_MS = Number(import.meta.env.VITE_ANALYSIS_TIMEOUT_MS || 90000);

function mapHttpFailure(status: number, payload: unknown): AnalysisRequestError {
  const error = (payload as { error?: { kind?: string; message?: string } } | null)?.error;
  const message = error?.message;

  if (status === 503 || error?.kind === 'not-configured') {
    return new AnalysisRequestError(
      'not-configured',
      message ?? '服务端未配置模型凭据，暂时无法分析',
    );
  }
  if (status === 429 || error?.kind === 'rate-limit') {
    return new AnalysisRequestError('rate-limit', message ?? '模型服务限流，请稍后重试');
  }
  if (status === 504 || error?.kind === 'timeout') {
    return new AnalysisRequestError('timeout', message ?? '分析超时，请重试');
  }
  if (status === 502 && error?.kind === 'invalid-output') {
    return new AnalysisRequestError(
      'invalid-output',
      message ?? '模型输出未通过引用校验，已拒绝展示',
    );
  }
  if (status === 400) {
    return new AnalysisRequestError('bad-request', message ?? '确认稿不符合分析要求');
  }
  return new AnalysisRequestError('upstream', message ?? '分析服务暂时不可用，请重试');
}

/**
 * 只发送用户确认稿文字，不发送截图、文件或草稿。
 * 响应在展示前仍会做一次结构检查，避免异常响应直接进入界面。
 */
export async function requestAnalysis(
  materialText: string,
  options: { signal?: AbortSignal; sourceType?: 'text' | 'image' } = {},
): Promise<AnalysisResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort);

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        material: materialText,
        sourceType: options.sourceType ?? 'text',
      }),
      signal: controller.signal,
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw mapHttpFailure(response.status, payload);
    }

    const result = (payload as { result?: AnalysisResult } | null)?.result;
    if (
      !result ||
      !Array.isArray(result.sections) ||
      result.sections.length !== 4 ||
      !Array.isArray(result.citations)
    ) {
      throw new AnalysisRequestError('invalid-output', '分析服务返回的结构不完整，已拒绝展示');
    }
    return result;
  } catch (error) {
    if (error instanceof AnalysisRequestError) throw error;
    if ((error as Error)?.name === 'AbortError') {
      if (options.signal?.aborted) {
        throw new AnalysisRequestError('cancelled', '分析已取消');
      }
      throw new AnalysisRequestError('timeout', `分析超时（${Math.round(TIMEOUT_MS / 1000)} 秒），请重试`);
    }
    throw new AnalysisRequestError('network', '无法连接分析服务，请确认服务端已启动');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}
