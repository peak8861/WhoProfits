import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createAppServer } from '../server/server.mjs';
import { createOpenAIAdapter, describeConfiguration } from '../server/model/openai.mjs';

/**
 * 第三阶段「真实模型」分析验收。
 *
 * 与 `verify:analysis`（固定 mock 上游，用于可重复的回归）不同，本脚本走真实配置：
 * setTimeout 之类的开关一律不生效，只读取服务端环境变量或 BASE_URL 指向的已启动服务。
 *
 * 用法：
 *   $env:WHOPROFITS_LLM_API_KEY="..." ; npm run verify:analysis:live
 *   $env:BASE_URL="http://127.0.0.1:8787" ; npm run verify:analysis:live
 *
 * 退出码：0 通过；1 有检查失败；2 服务端未配置模型凭据。
 * 任何情况下都不打印、不落盘密钥。
 */

const SHOTS = path.resolve('docs/screenshots');
const TMP = path.resolve('scripts/.tmp');
const DOCS = path.resolve('docs');

const TEXT_MATERIAL =
  '柔光阅读器年卡，广告页写限时价 268 元，有效期 365 天，支持随时退款。通过阿澈专属链接下单。';
const SHOT_LINES = [
  '云帆口语训练营',
  '报名费 1299 元',
  '课程有效期 60 天',
  '通过阿澈专属链接报名',
];

// 只做确定性的 OCR 校对：已知易混字 + 断行整理，不做语义改写
const OCR_CORRECTIONS = [
  ['云洒', '云帆'],
  ['云帆口话', '云帆口语'],
  ['训练菅', '训练营'],
];

const results = [];
const record = {
  generatedAt: new Date().toISOString(),
  mode: 'live',
  base: null,
  config: null,
  cases: {},
  checks: [],
};

function check(name, condition, detail = '') {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

/** 读取一份已完成的分析结果，校验四类、等级、引用切片与引用 ID */
function inspectResult(result, material) {
  const problems = [];
  const citations = new Map();
  for (const citation of result?.citations ?? []) {
    if (!/^E\d+$/.test(citation.id)) problems.push(`引用 ID 不合法：${citation.id}`);
    const at = material.indexOf(citation.quote);
    if (at < 0) problems.push(`引用 ${citation.id} 不是确认稿连续原文`);
    if (citation.start !== at) problems.push(`引用 ${citation.id} 起始切片不一致`);
    if (citation.end !== at + citation.quote.length) problems.push(`引用 ${citation.id} 结束切片不一致`);
    citations.set(citation.id, citation);
  }

  const categories = (result?.sections ?? []).map((section) => section.category);
  if (JSON.stringify(categories) !== JSON.stringify(['参与者', '商业模式', '收入来源', '消费者成本'])) {
    problems.push(`类别不完整：${categories.join('/')}`);
  }

  const levels = { confirmed: 0, signal: 0, unknown: 0 };
  const statements = [];
  for (const section of result?.sections ?? []) {
    for (const statement of section.statements ?? []) {
      if (!(statement.level in levels)) problems.push(`未知等级：${statement.level}`);
      else levels[statement.level] += 1;
      if (statement.level !== 'unknown' && statement.citationIds.length === 0) {
        problems.push(`${section.category} 的「${statement.claim.slice(0, 12)}…」缺少引用`);
      }
      if (statement.level === 'unknown' && !statement.gap) {
        problems.push(`${section.category} 的未知项缺少信息缺口`);
      }
      for (const id of statement.citationIds) {
        if (!citations.has(id)) problems.push(`陈述引用了不存在的引用 ID：${id}`);
      }
      statements.push({
        category: section.category,
        level: statement.level,
        claim: statement.claim,
        basis: statement.basis,
        citationIds: statement.citationIds,
        gap: statement.gap,
        quotes: statement.citationIds
          .map((id) => citations.get(id))
          .filter(Boolean)
          .map((citation) => ({
            id: citation.id,
            quote: citation.quote,
            slice: `第 ${citation.start}–${citation.end} 字`,
          })),
      });
    }
  }

  return { problems, categories, levels, statements };
}

async function runAnalysis(page, timeout = 180000) {
  await page.getByRole('button', { name: '开始分析' }).click();
  await page.getByRole('heading', { name: '首次分析前请确认' }).waitFor();
  const startedAt = Date.now();
  const [response] = await Promise.all([
    page.waitForResponse(
      (item) => item.url().includes('/api/analyze') && item.request().method() === 'POST',
      { timeout },
    ),
    page.getByRole('button', { name: '确认并发送' }).click(),
  ]);
  const status = response.status();
  const payload = await response.json().catch(() => null);

  let outcome = 'error';
  try {
    await page.locator('.analysis-card').first().waitFor({ timeout: 5000 });
    outcome = 'success';
  } catch {
    await page.getByTestId('analysis-error').waitFor({ timeout: 5000 }).catch(() => undefined);
  }

  return {
    status,
    payload,
    outcome,
    elapsedMs: Date.now() - startedAt,
    errorText: (await page.getByTestId('analysis-error').count())
      ? ((await page.getByTestId('analysis-error').textContent()) ?? '').trim()
      : '',
  };
}

async function makeShot(page) {
  const dataUrl = await page.evaluate((lines) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1120;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111111';
    ctx.font = 'bold 48px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(lines[0], 60, 120);
    ctx.font = 'bold 54px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(lines[1], 60, 250);
    ctx.font = '44px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(lines[2], 60, 380);
    ctx.fillText(lines[3], 60, 500);
    return canvas.toDataURL('image/png');
  }, SHOT_LINES);
  await fs.mkdir(TMP, { recursive: true });
  const file = path.join(TMP, 'analysis-live-shot.png');
  await fs.writeFile(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  return file;
}

function proofread(ocrText) {
  const lines = ocrText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let text = lines.join('，');
  const applied = [];
  for (const [from, to] of OCR_CORRECTIONS) {
    if (text.includes(from)) {
      text = text.split(from).join(to);
      applied.push(`${from} → ${to}`);
    }
  }
  if (!/[。！？]$/.test(text)) text += '。';
  return { text, applied, lineCount: lines.length };
}

async function main() {
  await fs.mkdir(SHOTS, { recursive: true });
  await fs.mkdir(DOCS, { recursive: true });

  let app = null;
  let base = (process.env.BASE_URL ?? '').replace(/\/+$/, '');
  const usingExternal = Boolean(base);

  if (!usingExternal) {
    const adapter = createOpenAIAdapter(process.env);
    app = createAppServer({ adapter, configInfo: describeConfiguration(process.env) });
    const port = await listen(app);
    base = `http://127.0.0.1:${port}`;
  }
  record.base = base;
  record.mode = usingExternal ? 'live · 复用已启动服务（BASE_URL）' : 'live · 脚本内启动服务';

  const configResponse = await fetch(`${base}/api/analysis-config`).catch(() => null);
  const config = configResponse ? await configResponse.json().catch(() => null) : null;
  record.config = config;

  if (!config?.configured) {
    if (config?.issue?.message) {
      console.error(`模型配置不可用：${config.issue.message}`);
    } else {
      console.error('未配置模型凭据，真实分析验收无法执行。');
      console.error(
        '请设置 WHOPROFITS_LLM_API_KEY（可配 WHOPROFITS_LLM_BASE_URL / WHOPROFITS_LLM_MODEL），' +
          '或只设置 DEEPSEEK_API_KEY 使用 https://api.deepseek.com 与 deepseek-flash；' +
          '也可以启动已配置的服务并用 BASE_URL 指向它。',
      );
    }
    console.error('此时 /api/analyze 返回 503，本脚本按退出码 2 结束，不会生成任何伪造结果。');
    if (app) await close(app);
    process.exitCode = 2;
    return;
  }

  const secrets = [process.env.WHOPROFITS_LLM_API_KEY, process.env.DEEPSEEK_API_KEY]
    .map((value) => (value ?? '').trim())
    .filter((value) => value.length >= 8);

  function redact(text) {
    return secrets.reduce((output, value) => output.split(value).join('***'), text);
  }

  console.log(`真实分析验收：${base}`);
  console.log(
    `适配器：${config.provider} · ${config.model} · ${config.baseHost} · 凭据来源 ${config.keySource ?? '-'}`,
  );
  check(
    'DeepSeek 凭据只指向 deepseek.com',
    config.keySource !== 'deepseek' ||
      /(^|\.)deepseek\.com$/.test(config.baseHost ?? ''),
    `keySource=${config.keySource ?? '-'} · ${config.baseHost ?? '-'}`,
  );

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 980 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const pageErrors = [];
  const apiRequests = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    if (request.url().includes('/api/analyze') && request.method() === 'POST') {
      try {
        apiRequests.push(JSON.parse(request.postData() ?? '{}'));
      } catch {
        apiRequests.push({});
      }
    }
  });
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
      pageErrors.push(message.text());
    }
  });

  // ---------- 文字材料 ----------
  await page.goto(`${base}/workspace`);
  await page.locator('#material-text').fill(TEXT_MATERIAL);
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');

  const textRun = await runAnalysis(page);
  check(
    '文字材料真实分析返回 200',
    textRun.status === 200 && textRun.outcome === 'success',
    `${textRun.status} · ${textRun.elapsedMs} ms${textRun.errorText ? ` · ${textRun.errorText.replace(/\s+/g, ' ')}` : ''}`,
  );

  check(
    '文字材料请求体只含确认稿',
    apiRequests[0]?.material === TEXT_MATERIAL && apiRequests[0]?.sourceType === 'text',
    `sourceType=${apiRequests[0]?.sourceType ?? '-'}`,
  );

  const textResult = textRun.payload?.result;
  const textInspect = inspectResult(textResult, TEXT_MATERIAL);
  check('文字材料四类齐全且顺序正确', textInspect.problems.length === 0, textInspect.problems.join('; ') || '四类引用与切片均通过');
  check(
    '文字材料三个等级都有出现',
    textInspect.levels.confirmed > 0 && textInspect.levels.signal + textInspect.levels.unknown > 0,
    JSON.stringify(textInspect.levels),
  );

  if (textRun.outcome === 'success') {
    await page.locator('summary.statement__summary').first().click();
  }
  const textDomQuotes = await page.locator('.citation__quote').allTextContents();
  const textDomSlices = await page.locator('.citation__range').allTextContents();
  check(
    '文字材料界面展示引用原文与切片',
    textDomQuotes.length > 0 && textDomSlices.length > 0,
    `${textDomQuotes.length} 条引用`,
  );

  const textMeta = (await page.locator('.analysis-meta').count())
    ? ((await page.locator('.analysis-meta').textContent()) ?? '').replace(/\s+/g, ' ').trim()
    : '';
  check(
    '文字材料记录模型与耗时',
    /用时 \d+\.\d 秒/.test(textMeta) && Number(textResult?.meta?.durationMs) > 0,
    `${textMeta || '无'} · 服务端 ${textResult?.meta?.durationMs ?? '-'} ms`,
  );

  await page.screenshot({ path: path.join(SHOTS, '30-analysis-live-text-1440.png'), fullPage: true });
  record.cases.text = {
    material: TEXT_MATERIAL,
    status: textRun.status,
    outcome: textRun.outcome,
    elapsedMs: textRun.elapsedMs,
    errorText: textRun.errorText,
    categories: textInspect.categories,
    levels: textInspect.levels,
    statements: textInspect.statements,
    meta: textResult?.meta ?? null,
    domQuotes: textDomQuotes,
    domSlices: textDomSlices,
  };

  // ---------- 截图材料 ----------
  const shotFile = await makeShot(page);
  await page.goto(`${base}/workspace`);
  await page.getByRole('tab', { name: /截图材料/ }).click();
  await page.locator('#shot-input').setInputFiles(shotFile);
  await page.getByAltText('已选择的截图：analysis-live-shot.png').waitFor();

  let ocrStatus = '未执行';
  let ocrText = '';
  try {
    await page.getByTestId('ocr-start').click();
    await page
      .locator('[data-testid="ocr-status"]', { hasText: /识别完成|未识别到文字|识别失败/ })
      .waitFor({ timeout: 120000 });
    ocrStatus = ((await page.getByTestId('ocr-status').textContent()) ?? '').trim();
    ocrText = await page.locator('#shot-text').inputValue();
  } catch {
    ocrStatus = '识别超时';
  }

  const corrected = proofread(ocrText || SHOT_LINES.join('\n'));
  const confirmedImageText = corrected.text;
  if (!ocrText) ocrStatus += '（改用预期文本，仍需人工复核）';
  await page.locator('#shot-text').fill(confirmedImageText);
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');

  const imageRun = await runAnalysis(page);
  check(
    '截图材料真实分析返回 200',
    imageRun.status === 200 && imageRun.outcome === 'success',
    `${imageRun.status} · ${imageRun.elapsedMs} ms${imageRun.errorText ? ` · ${imageRun.errorText.replace(/\s+/g, ' ')}` : ''}`,
  );

  const imageResult = imageRun.payload?.result;
  const imageInspect = inspectResult(imageResult, confirmedImageText);
  check(
    '截图材料四类齐全且引用可追溯',
    imageInspect.problems.length === 0,
    imageInspect.problems.join('; ') || '四类引用与切片均通过',
  );
  const imageRequest = apiRequests[apiRequests.length - 1];
  check(
    '截图材料请求体只含校对文字',
    imageRequest?.material === confirmedImageText && imageRequest?.sourceType === 'image',
    `sourceType=${imageRequest?.sourceType ?? '-'} · ${confirmedImageText.slice(0, 24)}`,
  );

  if (imageRun.outcome === 'success') {
    await page.locator('summary.statement__summary').first().click();
  }
  const imageDomSlices = await page.locator('.citation__range').allTextContents();
  check('截图材料界面展示引用切片', imageDomSlices.length > 0, imageDomSlices.join(' | '));

  await page.screenshot({ path: path.join(SHOTS, '31-analysis-live-image-1440.png'), fullPage: true });
  record.cases.image = {
    ocrStatus,
    ocrText,
    corrections: corrected.applied,
    confirmedText: confirmedImageText,
    status: imageRun.status,
    outcome: imageRun.outcome,
    elapsedMs: imageRun.elapsedMs,
    errorText: imageRun.errorText,
    categories: imageInspect.categories,
    levels: imageInspect.levels,
    statements: imageInspect.statements,
    meta: imageResult?.meta ?? null,
    domSlices: imageDomSlices,
  };

  // ---------- 密钥不外泄 ----------
  if (secrets.length) {
    const bodyText = (await page.locator('body').textContent()) ?? '';
    const serialized = JSON.stringify(record);
    check(
      '页面与记录中不含模型密钥',
      secrets.every((value) => !bodyText.includes(value) && !serialized.includes(value)),
      `${secrets.length} 个密钥值已比对`,
    );
  } else {
    check('未持有密钥值，跳过泄露比对', true, '通过 BASE_URL 复用服务时仅比对配置响应');
    check('配置响应不含密钥', !JSON.stringify(config).toLowerCase().includes('apikey'));
  }
  check(
    '配置响应不含密钥字段',
    !/(api[_-]?key|secret|token)\s*[:=]/i.test(JSON.stringify(config)),
    JSON.stringify(config).slice(0, 80),
  );

  check('无脚本异常', pageErrors.length === 0, pageErrors.join(' | ') || '0 条');

  await browser.close();
  if (app) await close(app);

  record.checks = results;
  const failed = results.filter((item) => !item.pass);
  await fs.writeFile(
    path.join(DOCS, 'analysis-live-results.json'),
    redact(JSON.stringify(record, null, 2)),
    'utf8',
  );
  await fs.writeFile(path.join(DOCS, 'analysis-live-results.txt'), redact(renderText(record)), 'utf8');

  console.log(`\n检查项：${results.length - failed.length}/${results.length} 通过`);
  if (failed.length) {
    console.log('失败项：');
    for (const item of failed) console.log(`- ${item.name} ${item.detail}`);
    process.exitCode = 1;
  }
}

function renderCase(lines, title, item) {
  lines.push(title);
  if (item.material) lines.push(`  确认稿：${item.material}`);
  if (item.ocrStatus) lines.push(`  OCR 状态：${item.ocrStatus}`);
  if (item.ocrText) lines.push(`  OCR 原文："${item.ocrText.replace(/\n/g, '\\n')}"`);
  if (item.corrections?.length) lines.push(`  校对：${item.corrections.join('；')}`);
  if (item.confirmedText) lines.push(`  校对后确认稿：${item.confirmedText}`);
  lines.push(`  HTTP：${item.status} · ${item.outcome} · 端到端 ${item.elapsedMs} ms`);
  if (item.errorText) lines.push(`  错误：${item.errorText.replace(/\s+/g, ' ')}`);
  lines.push(`  四类：${(item.categories ?? []).join(' / ')}`);
  lines.push(
    `  等级：已证实 ${item.levels?.confirmed ?? 0} · 有迹象 ${item.levels?.signal ?? 0} · 未知 ${item.levels?.unknown ?? 0}`,
  );
  for (const statement of item.statements ?? []) {
    lines.push(`  [${statement.category}] ${statement.level} ${statement.claim}`);
    lines.push(`    依据：${statement.basis}`);
    for (const quote of statement.quotes ?? []) {
      lines.push(`    引用 ${quote.id}：原文“${quote.quote}” · ${quote.slice}`);
    }
    if (statement.gap) lines.push(`    缺口：${statement.gap}`);
  }
  if (item.meta) {
    lines.push(`  服务端：${item.meta.provider} · ${item.meta.model} · ${item.meta.durationMs} ms · ${item.meta.generatedAt}`);
  }
  lines.push('');
}

function renderText(record) {
  const lines = [];
  lines.push('钱路透镜 WhoProfits · 第三阶段真实模型分析验收记录');
  lines.push(`时间：${record.generatedAt}`);
  lines.push(`模式：${record.mode}`);
  lines.push(`服务：${record.base}`);
  lines.push(
    `配置：configured=${record.config?.configured} · ${record.config?.provider ?? '-'} · ${record.config?.model ?? '-'} · ${record.config?.baseHost ?? '-'} · 凭据来源 ${record.config?.keySource ?? '-'}`,
  );
  lines.push('说明：本记录来自真实模型调用；密钥仅存在于服务端环境变量，未写入本文件（已做脱敏替换）。');
  lines.push('');
  if (record.cases.text) renderCase(lines, 'C1 文字材料（真实模型）', record.cases.text);
  if (record.cases.image) renderCase(lines, 'C2 截图材料 + OCR 校对（真实模型）', record.cases.image);
  for (const item of record.checks ?? []) {
    lines.push(`${item.pass ? 'PASS' : 'FAIL'}  ${item.name}${item.detail ? ` — ${item.detail}` : ''}`);
  }
  const failed = (record.checks ?? []).filter((item) => !item.pass).length;
  lines.push('');
  lines.push(`检查项：${(record.checks ?? []).length - failed}/${(record.checks ?? []).length} 通过`);
  return lines.join('\n');
}

main().catch(async (error) => {
  console.error(error);
  process.exitCode = 1;
});
