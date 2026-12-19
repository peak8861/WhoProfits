import { AdapterError } from './errors.mjs';
import { buildMessages, parseModelJson, validateModelOutput } from './analysis.mjs';
import { auditResult } from './claims.mjs';

export async function analyzeMaterial({ material, adapter, signal }) {
  const startedAt = Date.now();
  let content;
  try {
    content = await adapter.complete({ messages: buildMessages(material), signal });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new AdapterError('timeout', '模型调用超时，请重试', 504);
    }
    if (error instanceof AdapterError) throw error;
    throw new AdapterError('upstream', '模型服务调用失败，请重试', 502);
  }

  const parsed = parseModelJson(content);
  const validated = validateModelOutput(parsed, material);
  const audited = auditResult(validated, material);
  return {
    ...audited,
    meta: {
      provider: adapter.id,
      model: adapter.model,
      durationMs: Date.now() - startedAt,
      generatedAt: new Date().toISOString(),
    },
  };
}
