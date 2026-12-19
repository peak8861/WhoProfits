import { AdapterError } from '../errors.mjs';

export const OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
export const DEEPSEEK_DEFAULT_MODEL = 'deepseek-flash';

export const NOT_CONFIGURED_MESSAGE =
  '服务端尚未配置模型凭据，无法发起真实分析。请设置环境变量 WHOPROFITS_LLM_API_KEY，或只设置 DEEPSEEK_API_KEY 使用 DeepSeek，然后重启服务。';

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return 'invalid';
  }
}

export function isDeepSeekHost(host) {
  return host === 'deepseek.com' || host.endsWith('.deepseek.com');
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * 解析服务端模型配置，优先级：
 * 1. WHOPROFITS_LLM_API_KEY：显式配置，可指向任意 OpenAI 兼容端点；
 * 2. DEEPSEEK_API_KEY：只允许指向 deepseek.com，否则禁用，避免把 DeepSeek 专用密钥发到其他域名；
 * 3. 都没有：未配置。
 */
export function resolveModelConfig(env = process.env) {
  const explicitKey = (env.WHOPROFITS_LLM_API_KEY ?? '').trim();
  const deepseekKey = (env.DEEPSEEK_API_KEY ?? '').trim();
  const explicitBase = (env.WHOPROFITS_LLM_BASE_URL ?? '').trim();
  const explicitModel = (env.WHOPROFITS_LLM_MODEL ?? '').trim();

  if (explicitKey) {
    const baseUrl = (explicitBase || OPENAI_BASE_URL).replace(/\/+$/, '');
    return {
      ok: true,
      config: {
        apiKey: explicitKey,
        keySource: 'whoprofits',
        baseUrl,
        baseHost: hostOf(baseUrl),
        model: explicitModel || 'gpt-4o-mini',
      },
    };
  }

  if (deepseekKey) {
    const baseUrl = (explicitBase || DEEPSEEK_BASE_URL).replace(/\/+$/, '');
    const baseHost = hostOf(baseUrl);
    if (!isDeepSeekHost(baseHost)) {
      return {
        ok: false,
        issue: {
          kind: 'key-domain-mismatch',
          message: `检测到 DEEPSEEK_API_KEY，但 WHOPROFITS_LLM_BASE_URL 指向 ${baseHost}。为避免把 DeepSeek 专用密钥发往其他域名，分析已禁用；请改用 WHOPROFITS_LLM_API_KEY，或把 WHOPROFITS_LLM_BASE_URL 设为 https://api.deepseek.com。`,
        },
      };
    }
    return {
      ok: true,
      config: {
        apiKey: deepseekKey,
        keySource: 'deepseek',
        baseUrl,
        baseHost,
        model: explicitModel || DEEPSEEK_DEFAULT_MODEL,
      },
    };
  }

  return { ok: false, issue: null };
}

/**
 * OpenAI 兼容的聊天补全适配器。
 * 凭据只从服务端环境变量读取，绝不进入前端构建或接口响应。
 */
export function createOpenAIAdapter(env = process.env) {
  const resolved = resolveModelConfig(env);
  if (!resolved.ok) return null;

  const { apiKey, baseUrl, model, baseHost, keySource } = resolved.config;
  const timeoutMs = positiveNumber(env.WHOPROFITS_LLM_TIMEOUT_MS, 60000);
  const jsonMode = env.WHOPROFITS_LLM_JSON_MODE !== '0';

  return {
    id: 'openai-compatible',
    model,
    baseHost,
    keySource,
    async complete({ messages, signal }) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onAbort = () => controller.abort();
      signal?.addEventListener('abort', onAbort);
      try {
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages,
            temperature: 0.2,
            ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          if (response.status === 429) {
            throw new AdapterError('rate-limit', '模型服务限流，请稍后重试', 429);
          }
          if (response.status === 401 || response.status === 403) {
            throw new AdapterError('auth', '模型服务鉴权失败，请检查服务端凭据配置', 502);
          }
          throw new AdapterError('upstream', `模型服务返回 ${response.status}`, 502);
        }

        const data = await response.json();
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          throw new AdapterError('upstream', '模型返回了空内容', 502);
        }
        return content;
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        if (error?.name === 'AbortError') {
          throw new AdapterError('timeout', '模型调用超时，请重试', 504);
        }
        throw new AdapterError('upstream', '无法连接模型服务，请检查服务端配置', 502);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}

export function describeAdapter(adapter) {
  if (!adapter) {
    return { configured: false, provider: null, model: null, baseHost: null, keySource: null };
  }
  return {
    configured: true,
    provider: adapter.id,
    model: adapter.model,
    baseHost: adapter.baseHost ?? null,
    keySource: adapter.keySource ?? 'whoprofits',
  };
}

/** 供服务端展示配置状态：包含配置失败原因，不含任何密钥 */
export function describeConfiguration(env = process.env) {
  const resolved = resolveModelConfig(env);
  if (!resolved.ok) {
    return {
      configured: false,
      provider: null,
      model: null,
      baseHost: null,
      keySource: null,
      issue: resolved.issue,
    };
  }
  const { baseHost, model, keySource } = resolved.config;
  return {
    configured: true,
    provider: 'openai-compatible',
    model,
    baseHost,
    keySource,
    issue: null,
  };
}
