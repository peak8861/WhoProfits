import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 离线备用版验收：直接用本机 Chrome 打开 deliverables/offline-demo.html（file://）。
 * 只验证离线页面自身：不启动服务、不访问网络、不调用模型。
 */

const ROOT = process.cwd();
const FILE_PATH = path.join(ROOT, 'deliverables', 'offline-demo.html');
const FILE_URL = pathToFileURL(FILE_PATH).href;
const DOCS = path.join(ROOT, 'docs');
const SHOTS = path.join(DOCS, 'screenshots');
const results = [];

function check(name, condition, detail = '') {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function summarize(name, pass, detail) {
  return `${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`;
}

async function main() {
  await fs.mkdir(SHOTS, { recursive: true });
  const html = await fs.readFile(FILE_PATH, 'utf8');
  const startedAt = new Date();

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
  });
  const page = await context.newPage();

  const requests = [];
  const consoleErrors = [];
  page.on('request', (request) => requests.push({ type: request.resourceType(), url: request.url() }));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

  await page.goto(FILE_URL);
  await page.waitForLoadState('load');

  const text = async (testId) => (await page.getByTestId(testId).textContent()) ?? '';

  // ---------- 静态边界 ----------
  check('页面标题包含“钱路透镜”与“离线备用版”', (await page.title()).includes('钱路透镜') && (await page.title()).includes('离线备用版'));
  check('页头显示离线备用版徽章', await page.getByTestId('offline-badge').isVisible(), await text('offline-badge'));
  check('没有任何 http(s) 请求', requests.every((item) => !/^https?:/i.test(item.url)), `请求 ${requests.length} 个，全部为 file://`);
  check('未引用外部脚本或样式', !/<script[^>]+src=/i.test(html) && !/<link[^>]+href=/i.test(html));
  check('文件内没有远程地址', !/https?:\/\//i.test(html));
  check('文件内没有模型密钥痕迹', !/sk-[A-Za-z0-9]/.test(html) && !/Authorization|Bearer/i.test(html));
  check('文件内没有网络请求 API', !/fetch\s*\(|XMLHttpRequest/.test(html));
  check('文件内不写 localStorage', !/localStorage\s*(?:\.|\[)|indexedDB\s*(?:\.|\()/i.test(html));
  check('页面明确标注 OCR 与模型分析不可用', (await page.locator('body').textContent()).includes('截图上传与中文 OCR') && (await page.locator('body').textContent()).includes('需要完整服务版与服务端模型凭据'));

  // ---------- 首月 + 续费示例 ----------
  await page.getByRole('button', { name: '首月 + 续费' }).click();
  await page.getByRole('button', { name: '核对材料' }).click();
  const firstMonth = await text('estimate-first-month');
  const monthly = await text('estimate-monthly');
  check('示例：首月标价 9.90 元', firstMonth.includes('9.90 元'), firstMonth);
  check('示例：次月起每月 19.90 元', monthly.includes('19.90 元'), monthly);
  check('示例：默认 12 个月合计 228.80 元', (await text('estimate-formula')).includes('228.80 元'), await text('estimate-formula'));
  check('示例：12 个月按钮处于选中态', (await page.getByTestId('estimate-option-12').getAttribute('aria-pressed')) === 'true');

  await page.getByTestId('estimate-option-3').click();
  check('切换 3 个月：公式 49.70 元', (await text('estimate-formula')).includes('9.90 ＋ 19.90 × 2 ＝ 49.70 元'), await text('estimate-formula'));
  check('切换 3 个月：按钮 aria-pressed 正确', (await page.getByTestId('estimate-option-3').getAttribute('aria-pressed')) === 'true');
  await page.getByTestId('estimate-option-1').click();
  check('切换 1 个月：仅首月 9.90 元', (await text('estimate-formula')).includes('9.90 元（仅首月）'), await text('estimate-formula'));

  const questions = await page.locator('.question__text').allTextContents();
  check('自动续费材料产生“何时关闭”问题', questions.some((item) => item.includes('最晚什么时候关闭')), questions.join(' / '));
  check('专属链接材料产生“是否分成”问题', questions.some((item) => item.includes('分成')), questions.join(' / '));
  await page.getByRole('button', { name: '复制问题' }).first().click();
  const copyStatus = await text('status');
  check('复制问题有明确反馈', copyStatus.includes('已复制') || copyStatus.includes('已选中'), copyStatus);

  const relationTexts = await page.locator('.relation__value').allTextContents();
  check('关系行包含推广线索（阿澈）', relationTexts.some((item) => item.includes('阿澈')), relationTexts.join(' / '));
  check('关系行把收款方标为未知', relationTexts.some((item) => item.includes('未知（材料未写明）')), relationTexts.join(' / '));

  // ---------- 全新文字（不在示例按钮里） ----------
  const newMaterial =
    '松果听书会员，首月 1.00 元，次月起每月 25.00 元，自动续费。通过小满专属链接开通。';
  await page.locator('#material').fill(newMaterial);
  check('修改材料后旧结果立即失效', (await page.locator('#result').textContent()).includes('还没有核对材料') && (await text('status')).includes('已失效'));
  await page.getByRole('button', { name: '核对材料' }).click();
  check('新文字：12 个月合计 276.00 元', (await text('estimate-formula')).includes('276.00 元'), await text('estimate-formula'));
  check('新文字：推广线索为小满', (await page.locator('.relation__value').allTextContents()).some((item) => item.includes('小满')));

  // ---------- 改价 ----------
  await page.locator('#material').fill(newMaterial.replace('25.00', '29.90'));
  await page.getByRole('button', { name: '核对材料' }).click();
  check('改价后：12 个月合计 329.90 元', (await text('estimate-formula')).includes('329.90 元'), await text('estimate-formula'));
  check('改价后：次月起每月 29.90 元', (await text('estimate-monthly')).includes('29.90 元'), await text('estimate-monthly'));

  // ---------- 补充条款 + 定位原文 ----------
  await page.locator('#material').fill('松果听书会员，首月 1.00 元。广告写限时优惠。');
  await page.getByRole('button', { name: '核对材料' }).click();
  check('缺续费价：明确说算不出', (await text('estimate-unavailable')).includes('暂时算不出'), await text('estimate-unavailable'));
  check('缺续费价：列出缺什么', (await text('estimate-missing')).includes('次月起的续费价格'), await text('estimate-missing'));

  await page.locator('#supplement').fill('次月起每月 29.90 元，可随时关闭自动续费。');
  await page.getByRole('button', { name: '应用补充条款' }).click();
  check('补充条款后：12 个月合计 329.90 元', (await text('estimate-formula')).includes('329.90 元'), await text('estimate-formula'));
  check('补充条款单独标注来源', (await text('supplement-text')).includes('29.90 元'), await text('supplement-text'));
  check('补充后仍显示“含补充条款”', (await page.locator('.meta-grid').textContent()).includes('含补充条款'));

  await page.locator('[data-testid="estimate-monthly"] button').click();
  const markText = await page.locator('[data-testid="supplement-text"] mark.evidence-mark').textContent();
  check('定位原文：补充条款内高亮“29.90 元”', markText === '29.90 元', markText ?? '(无高亮)');
  check('定位原文：出现“返回结论”', await page.getByRole('button', { name: '返回结论' }).isVisible());

  // ---------- 缺价与冲突示例 ----------
  await page.getByRole('button', { name: '缺续费价', exact: true }).click();
  await page.getByRole('button', { name: '核对材料' }).click();
  check('缺价示例：只说算不出', (await text('estimate-unavailable')).includes('暂时算不出'));
  check('缺价示例：原因是没写续费价', (await text('estimate-missing')).includes('确认稿没有写次月起的续费价格。'), await text('estimate-missing'));

  await page.getByRole('button', { name: '两处价格冲突' }).click();
  await page.getByRole('button', { name: '核对材料' }).click();
  check('冲突示例：不做本地试算', (await page.locator('body').textContent()).includes('这部分暂不做本地试算'));
  const conflictReasons = await page.locator('[data-testid="estimate-unsupported"] li').allTextContents();
  check('冲突示例：并列两个金额并说明不合并', conflictReasons.some((item) => item.includes('19.90 元、29.90 元') && item.includes('价格冲突')), conflictReasons.join(' / '));

  // ---------- 人工示例回查 ----------
  const firstExampleQuote = '星芽训练营，报名页标价 299 元。';
  await page.getByRole('button', { name: '在示例原文中回查' }).first().click();
  const exampleMark = await page.locator('#example-source mark.evidence-mark').textContent();
  check('示例回查：高亮原文片段', exampleMark === firstExampleQuote, exampleMark ?? '(无高亮)');
  check('示例回查：显示切片位置', (await text('example-evidence')).includes('第 0–'), await text('example-evidence'));
  await page.getByTestId('example-back').click();
  check('示例回查：返回卡片后取消高亮', (await page.locator('#example-source mark.evidence-mark').count()) === 0);

  // ---------- A 轮：金额计费语义 ----------
  const resultText = async () => (await page.locator('#result').textContent()) ?? '';
  const reasonTexts = async () =>
    (await page.locator('[data-testid="estimate-missing"] li, [data-testid="estimate-unsupported"] li').allTextContents()).join(' / ');
  const formulaText = async () =>
    (await page.locator('[data-testid="estimate-formula"]').count()) > 0 ? await text('estimate-formula') : '';
  const monthlyText = async () =>
    (await page.locator('[data-testid="estimate-monthly"]').count()) > 0 ? await text('estimate-monthly') : '';

  await page.locator('#material').fill('首月9.90元，次月起按月自动续费，价格见续费页，赠送价值100元的课程。');
  await page.getByRole('button', { name: '核对材料' }).click();
  let roundA = await resultText();
  check('赠品金额不顶替续费价：明确说算不出', roundA.includes('暂时算不出'), await reasonTexts());
  check('赠品金额不顶替续费价：说明续费价以续费页为准', (await reasonTexts()).includes('续费页'), await reasonTexts());
  await page.screenshot({ path: path.join(SHOTS, '48-offline-gift-unknown-1440.png'), fullPage: true });

  await page.locator('#material').fill('首月9.90元，次月起每月29.90元，另赠价值100元的课程。');
  await page.getByRole('button', { name: '核对材料' }).click();
  check('赠品金额不参与试算：12 个月 338.80 元', (await formulaText()).includes('338.80 元'), await formulaText());
  check('赠品金额不参与试算：次月起每月 29.90 元', (await monthlyText()).includes('29.90 元'), await monthlyText());
  await page.screenshot({ path: path.join(SHOTS, '49-offline-gift-ready-1440.png'), fullPage: true });

  await page.locator('#material').fill('首月9.90元。次月起每月29.90元或39.90元，具体以续费页为准。');
  await page.getByRole('button', { name: '核对材料' }).click();
  roundA = await resultText();
  check(
    '「或」并列两个续费价：提示多价',
    roundA.includes('多个金额') && roundA.includes('29.90 元') && roundA.includes('39.90 元'),
    await reasonTexts(),
  );

  await page.locator('#material').fill('首月9.90元，次月起每月29.90元，第三个月起每月39.90元。');
  await page.getByRole('button', { name: '核对材料' }).click();
  roundA = await resultText();
  check('「第三个月起」：提示分段调价', roundA.includes('分段') && roundA.includes('39.90 元'), await reasonTexts());

  await page.locator('#material').fill('首月9.90元，次月起每月29.90元起。');
  await page.getByRole('button', { name: '核对材料' }).click();
  roundA = await resultText();
  check('「29.90元起」：提示起价', roundA.includes('起步价') && roundA.includes('29.90 元'), await reasonTexts());

  // ---------- 可视化：核心费用图表 ----------
  await page.locator('#material').fill('首月9.90元，次月起每月29.90元，连续包月。');
  await page.getByRole('button', { name: '核对材料' }).click();
  check('可视化：KPI 总支出 338.80 元', (await text('kpi-total')).includes('338.80 元'), await text('kpi-total'));
  check('可视化：环形图总额 338.80 元', (await text('donut-total')).includes('338.80 元'), await text('donut-total'));
  check('可视化：趋势摘要 338.80 元', (await text('trend-summary')).includes('338.80 元'), await text('trend-summary'));
  check('可视化：环形图有两个扇区', (await page.locator('.donut__segment').count()) === 2);
  await page.screenshot({ path: path.join(SHOTS, '52-offline-charts-1440.png'), fullPage: true });

  await page.locator('[data-testid="trend-slider"]').evaluate((element) => {
    element.value = '3';
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  check('可视化：滑块改 3 个月后 69.70 元', (await text('kpi-total')).includes('69.70 元'), await text('kpi-total'));

  await page.locator('#material').fill('首月9.90元，次月起自动续费，价格见续费页，赠送价值100元课程。');
  await page.getByRole('button', { name: '核对材料' }).click();
  check('可视化：续费价未知时不显示确定总额', (await text('kpi-total')).includes('暂无法确定'), await text('kpi-total'));
  check('可视化：续费价未知时不画环形图', (await page.locator('[data-testid="donut-chart"]').count()) === 0);
  check('可视化：续费价未知时不画趋势图', (await page.locator('[data-testid="trend-chart"]').count()) === 0);

  await page.locator('#material').fill('首月免费，次月起每月20元。');
  await page.getByRole('button', { name: '核对材料' }).click();
  check('可视化：免费首月 12 个月 220.00 元', (await text('kpi-total')).includes('220.00 元'), await text('kpi-total'));
  check('可视化：首月 0 元只画一个扇区', (await page.locator('.donut__segment').count()) === 1);

  // ---------- 触控与窄屏 ----------
  const smallTargets = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('button'));
    return nodes
      .filter((node) => node.offsetParent !== null)
      .map((node) => ({ text: (node.textContent ?? '').trim().slice(0, 12), height: Math.round(node.getBoundingClientRect().height) }))
      .filter((item) => item.height < 44);
  });
  check('可见按钮高度均 ≥ 44px', smallTargets.length === 0, smallTargets.map((item) => `${item.text}:${item.height}`).join(' '));

  await page.screenshot({ path: path.join(SHOTS, '46-offline-1440.png'), fullPage: true });
  await page.setViewportSize({ width: 320, height: 720 });
  const width320 = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  check('320px 无横向滚动', width320.scroll <= 320 && width320.body <= 320, JSON.stringify(width320));
  await page.screenshot({ path: path.join(SHOTS, '47-offline-320.png'), fullPage: true });

  // ---------- 无脚本错误 ----------
  check('无控制台错误与页面异常', consoleErrors.length === 0, consoleErrors.join(' | '));

  const passed = results.filter((item) => item.pass).length;
  const total = results.length;
  const failed = results.filter((item) => !item.pass);

  const lines = [];
  lines.push('钱路透镜 WhoProfits · 离线备用版验收记录');
  lines.push(`时间：${startedAt.toISOString()}（本机时区 ${Intl.DateTimeFormat().resolvedOptions().timeZone}）`);
  lines.push(`文件：${path.relative(ROOT, FILE_PATH).replace(/\\/g, '/')}`);
  lines.push(`地址：${FILE_URL}`);
  lines.push(`命令：npm run verify:offline`);
  lines.push(`环境：Node ${process.version} · ${process.platform} · Chrome channel=chrome（headless）· 视口 1440×900 / 320×720`);
  lines.push('性质：离线构造（单文件，无服务端、无模型调用）；用真实 Chrome 加载 file:// 页面；未访问网络。');
  lines.push('未覆盖：截图 OCR、四类模型结论、真实模型调用、服务端接口（均由完整服务版的其他脚本覆盖）。');
  lines.push('');
  lines.push(...results.map((item) => summarize(item.name, item.pass, item.detail)));
  lines.push('');
  lines.push(`检查项：${passed}/${total} 通过`);
  lines.push(`网络请求：${requests.length} 个（http/https ${requests.filter((item) => /^https?:/i.test(item.url)).length} 个）`);
  lines.push(`结果：${failed.length === 0 ? '通过' : '未通过'}`);
  lines.push('');

  const record = lines.join('\n');
  await fs.writeFile(path.join(DOCS, 'offline-check.txt'), record, 'utf8');
  await fs.writeFile(
    path.join(DOCS, 'offline-check.json'),
    JSON.stringify(
      {
        startedAt: startedAt.toISOString(),
        file: path.relative(ROOT, FILE_PATH).replace(/\\/g, '/'),
        node: process.version,
        platform: process.platform,
        chrome: 'channel=chrome, headless',
        passed,
        total,
        failed: failed.map((item) => item.name),
        requests,
        consoleErrors,
        results,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log('');
  console.log(`检查项：${passed}/${total} 通过`);
  console.log(`网络请求：${requests.length} 个（http/https ${requests.filter((item) => /^https?:/i.test(item.url)).length} 个）`);
  console.log(`记录：docs/offline-check.txt`);

  await browser.close();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
