import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeMaterial } from './analyze-service.mjs';
import { AdapterError, AnalysisError } from './errors.mjs';
import { describeAdapter, NOT_CONFIGURED_MESSAGE } from './model/openai.mjs';

const DEFAULT_STATIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const MAX_BODY_BYTES = 64 * 1024;
const MAX_MATERIAL_LENGTH = 4000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gzip': 'application/gzip',
  '.gz': 'application/gzip',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
};

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(body);
}

function sendError(response, status, kind, message) {
  sendJson(response, status, { error: { kind, message } });
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw Object.assign(new Error('请求体过大'), { status: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function handleAnalyze(request, response, adapter, configInfo) {
  let payload;
  try {
    const raw = await readBody(request);
    payload = JSON.parse(raw || '{}');
  } catch (error) {
    if (error?.status === 413) {
      sendError(response, 413, 'bad-request', '请求体超过 64 KiB 上限');
      return;
    }
    sendError(response, 400, 'bad-request', '请求体必须是合法 JSON');
    return;
  }

  const material = typeof payload?.material === 'string' ? payload.material.trim() : '';
  if (!material) {
    sendError(response, 400, 'bad-request', '缺少确认稿文字');
    return;
  }
  if (material.length > MAX_MATERIAL_LENGTH) {
    sendError(response, 400, 'bad-request', `确认稿超过 ${MAX_MATERIAL_LENGTH} 字符上限`);
    return;
  }
  if (payload.sourceType && !['text', 'image'].includes(payload.sourceType)) {
    sendError(response, 400, 'bad-request', '来源类型不合法');
    return;
  }

  if (!adapter) {
    sendError(response, 503, 'not-configured', configInfo?.issue?.message ?? NOT_CONFIGURED_MESSAGE);
    return;
  }

  try {
    const result = await analyzeMaterial({ material, adapter });
    sendJson(response, 200, { result });
  } catch (error) {
    if (error instanceof AdapterError) {
      sendError(response, error.status ?? 502, error.kind ?? 'upstream', error.message);
      return;
    }
    if (error instanceof AnalysisError) {
      sendError(response, 502, 'invalid-output', error.message);
      return;
    }
    sendError(response, 500, 'internal', '分析服务内部错误');
  }
}

async function serveStatic(request, response, staticDir) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendError(response, 405, 'method', '不支持的请求方法');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    sendError(response, 400, 'bad-request', '无效的路径');
    return;
  }

  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(staticDir, relative);
  if (!resolved.startsWith(path.resolve(staticDir))) {
    sendError(response, 403, 'forbidden', '禁止访问该路径');
    return;
  }

  let filePath = resolved;
  let content;
  try {
    content = await fs.readFile(filePath);
  } catch {
    if (path.extname(pathname)) {
      sendError(response, 404, 'not-found', '资源不存在');
      return;
    }
    filePath = path.join(staticDir, 'index.html');
    try {
      content = await fs.readFile(filePath);
    } catch {
      sendError(response, 404, 'not-found', '前端构建产物不存在，请先执行 npm run build');
      return;
    }
  }

  const type = MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  response.writeHead(200, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Cache-Control': pathname.startsWith('/ocr/') || pathname.startsWith('/assets/')
      ? 'public, max-age=86400'
      : 'no-cache',
    'Content-Length': content.length,
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  response.end(content);
}

export function createAppServer({
  adapter = null,
  configInfo = null,
  staticDir = DEFAULT_STATIC_DIR,
} = {}) {
  const info = configInfo ?? describeAdapter(adapter);
  return http.createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;

    if (pathname === '/api/analysis-config' && request.method === 'GET') {
      sendJson(response, 200, info);
      return;
    }

    if (pathname === '/api/analyze') {
      if (request.method !== 'POST') {
        sendError(response, 405, 'method', '只支持 POST');
        return;
      }
      await handleAnalyze(request, response, adapter, info);
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendError(response, 404, 'not-found', '接口不存在');
      return;
    }

    await serveStatic(request, response, staticDir);
  });
}
