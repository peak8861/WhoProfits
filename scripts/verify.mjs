import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const SHOTS = path.resolve('docs/screenshots');
const results = [];

function check(name, condition, detail = '') {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  await fs.mkdir(SHOTS, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'whoprofits-'));

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();

  const network = [];
  const consoleErrors = [];
  page.on('request', (request) => {
    const type = request.resourceType();
    const url = request.url();
    const local = url.startsWith(BASE) || url.startsWith('data:') || url.startsWith('blob:');
    if (type === 'fetch' || type === 'xhr' || type === 'websocket' || type === 'beacon' || !local) {
      network.push(`${type} ${url}`);
    }
  });
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

  await page.addInitScript(() => {
    const original = URL.revokeObjectURL.bind(URL);
    window.__revoked = [];
    URL.revokeObjectURL = (url) => {
      window.__revoked.push(url);
      original(url);
    };
  });

  // 用浏览器生成真实 PNG / JPEG / WebP，供上传测试
  await page.goto(`${BASE}/`);
  const dataUrls = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 420;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f4eee2';
    ctx.fillRect(0, 0, 720, 420);
    ctx.fillStyle = '#1f5c48';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('Xingya Camp 299', 40, 110);
    ctx.fillStyle = '#454c44';
    ctx.font = '26px sans-serif';
    ctx.fillText('trial 7 days', 40, 170);
    return {
      png: canvas.toDataURL('image/png'),
      jpeg: canvas.toDataURL('image/jpeg', 0.92),
      webp: canvas.toDataURL('image/webp', 0.92),
    };
  });
  const files = {};
  for (const [type, dataUrl] of Object.entries(dataUrls)) {
    const ext = type === 'jpeg' ? 'jpg' : type;
    const file = path.join(tmp, `fixture.${ext}`);
    await fs.writeFile(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
    files[type] = file;
  }
  const brokenFile = path.join(tmp, 'broken.png');
  await fs.writeFile(brokenFile, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));

  // ---------- 首页 ----------
  await page.goto(`${BASE}/`);
  check('首页标题', (await page.title()).includes('钱路透镜'));
  check('首页有粘贴文字入口', await page.getByRole('link', { name: '粘贴文字' }).isVisible());
  check('首页有选择截图入口', await page.getByRole('link', { name: '选择截图' }).isVisible());
  check(
    '首页有查看人工示例',
    await page.getByRole('link', { name: '查看人工示例' }).isVisible(),
  );
  check(
    '首页不再显示阶段话术',
    !(await page.locator('body').textContent())?.includes('第三阶段') &&
      !(await page.locator('body').textContent())?.includes('当前阶段能做什么'),
  );
  await page.screenshot({ path: path.join(SHOTS, '01-home-1440.png'), fullPage: true });

  // ---------- 文字流程 ----------
  await page.getByRole('link', { name: '粘贴文字' }).click();
  await page.getByRole('button', { name: '确认材料' }).click();
  const blankError = await page.getByTestId('form-error').textContent();
  check(
    '空文字被拒绝',
    page.url().includes('/workspace') && blankError.includes('不能为空'),
    blankError.trim(),
  );

  const materialText =
    '星芽训练营，报名页标价 299 元。通过阿禾专属链接报名。配套图片写着“免费试用 7 天”，后续费用以工具页面为准。';
  await page.locator('#material-text').fill(materialText);
  await page.screenshot({ path: path.join(SHOTS, '02-workspace-text-1440.png'), fullPage: true });
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  check('文字确认后进入回看页', page.url().endsWith('/report'));
  check(
    '回看页显示实际提交文字',
    (await page.getByTestId('confirmed-text').textContent()) === materialText,
  );
  check(
    '回看页显示来源类型',
    (await page.getByTestId('source-type').textContent()).includes('文字材料'),
  );
  check(
    '回看页显示分析待运行空态（不自动请求）',
    (await page.getByRole('heading', { name: '四类结论' }).isVisible()) &&
      (await page.getByRole('button', { name: '开始分析' }).isVisible()) &&
      (await page.locator('.analysis-card').count()) === 0,
  );
  await page.screenshot({ path: path.join(SHOTS, '03-report-text-1440.png'), fullPage: true });

  // 4001 字符拒绝
  await page.getByRole('button', { name: '返回修改' }).click();
  await page.locator('#material-text').fill('款'.repeat(4001));
  await page.getByRole('button', { name: '确认材料' }).click();
  const longError = await page.getByTestId('form-error').textContent();
  check('4,001 字符被拒绝', page.url().endsWith('/workspace') && longError.includes('4001'), longError.trim());

  // 4000 字符接受
  await page.locator('#material-text').fill('款'.repeat(4000));
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  const longText = await page.getByTestId('confirmed-text').textContent();
  check('4,000 字符可确认', longText.length === 4000);

  // 修改后重新确认
  await page.getByRole('button', { name: '返回修改' }).click();
  await page.locator('#material-text').fill('第二版材料：报名费 399 元，含资料包。');
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  check(
    '修改后重新确认显示新文本',
    (await page.getByTestId('confirmed-text').textContent()).includes('第二版材料'),
  );

  // 刷新清空
  await page.reload();
  check(
    '刷新回看页显示暂无材料',
    await page.getByRole('heading', { name: '暂无已确认材料' }).isVisible(),
  );
  check('空回看页有回工作台入口', await page.getByRole('button', { name: '回工作台' }).isVisible());

  // ---------- 示例 ----------
  await page.goto(`${BASE}/report?example=1`);
  check('示例标识虚构案例', await page.getByText('虚构案例 · 人工示例').isVisible());
  const levels = {};
  for (const level of ['已证实', '有迹象', '未知']) {
    levels[level] = await page.locator('.badge', { hasText: level }).count();
  }
  check(
    '示例三个等级可见',
    levels['已证实'] > 0 && levels['有迹象'] > 0 && levels['未知'] > 0,
    JSON.stringify(levels),
  );
  const exampleSource = await page.getByTestId('example-source').textContent();
  check(
    '示例引用与原文一致',
    exampleSource.includes('星芽训练营，报名页标价 299 元。') &&
      exampleSource.includes('通过阿禾专属链接报名。') &&
      exampleSource.includes('后续费用以工具页面为准。'),
  );
  // 证据展开（键盘）
  const firstSummary = page.locator('.statement__summary').first();
  await firstSummary.focus();
  await page.keyboard.press('Enter');
  check(
    '键盘可展开证据',
    await page.locator('.statement').first().evaluate((node) => node.open === true),
  );
  await page.screenshot({ path: path.join(SHOTS, '04-example-1440.png'), fullPage: true });

  // ---------- 截图流程 ----------
  await page.goto(`${BASE}/workspace`);
  await page.getByRole('tab', { name: /截图材料/ }).click();
  await page.locator('#shot-input').setInputFiles(files.png);
  await page.getByAltText('已选择的截图：fixture.png').waitFor();
  check('PNG 可预览', await page.getByAltText('已选择的截图：fixture.png').isVisible());

  await page.getByRole('button', { name: '确认材料' }).click();
  const supplementError = await page.getByTestId('form-error').textContent();
  check(
    '未补录文字不能确认截图',
    page.url().endsWith('/workspace') && supplementError.includes('请补录截图中的关键文字'),
    supplementError.trim(),
  );

  await page.locator('#shot-text').fill('截图显示：星芽训练营报名页，标价 299 元，工具免费试用 7 天。');
  check('截图预览文件名正确', await page.getByText('fixture.png').first().isVisible());

  // 替换为 JPEG、WebP
  await page.locator('#shot-input').setInputFiles(files.jpeg);
  await page.getByAltText('已选择的截图：fixture.jpg').waitFor();
  check('JPEG 可预览（替换生效）', await page.getByAltText('已选择的截图：fixture.jpg').isVisible());
  await page.locator('#shot-input').setInputFiles(files.webp);
  await page.getByAltText('已选择的截图：fixture.webp').waitFor();
  check('WebP 可预览（替换生效）', await page.getByAltText('已选择的截图：fixture.webp').isVisible());

  const revoked = await page.evaluate(() => window.__revoked);
  const imageSrc = await page.getByAltText('已选择的截图：fixture.webp').getAttribute('src');
  check('替换截图释放旧对象 URL', revoked.length >= 2, `revoked=${revoked.length}`);

  await page.screenshot({ path: path.join(SHOTS, '05-workspace-image-1440.png'), fullPage: true });
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  check(
    '截图材料回看显示来源与补录文字',
    (await page.getByTestId('source-type').textContent()).includes('截图材料') &&
      (await page.getByTestId('confirmed-text').textContent()).includes('免费试用 7 天'),
  );
  await page.locator('.preview-details summary').click();
  check(
    '回看页显示截图预览',
    await page.getByAltText('本次提交的截图：fixture.webp').isVisible(),
  );
  await page.screenshot({ path: path.join(SHOTS, '06-report-image-1440.png'), fullPage: true });

  // 移除截图 + 错误文件
  await page.getByRole('button', { name: '返回修改' }).click();
  const beforeRemove = await page.evaluate(() => window.__revoked.length);
  await page.getByRole('button', { name: '移除截图' }).click();
  await page.waitForTimeout(50);
  const afterRemove = await page.evaluate(() => window.__revoked.length);
  check('移除截图生效并释放对象 URL', afterRemove > beforeRemove && (await page.getByText('尚未选择截图。').isVisible()), `revoked ${beforeRemove} -> ${afterRemove}`);

  await page.locator('#shot-input').setInputFiles({
    name: 'evil.gif',
    mimeType: 'image/gif',
    buffer: Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
  });
  const typeError = await page.getByTestId('image-error').textContent();
  check('类型错误有提示', typeError.includes('不支持的文件类型'), typeError.trim());

  await page.locator('#shot-input').setInputFiles({
    name: 'huge.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  const sizeError = await page.getByTestId('image-error').textContent();
  check('超过 5 MiB 有提示', sizeError.includes('超过 5 MiB 上限'), sizeError.trim());

  await page.locator('#shot-input').setInputFiles(brokenFile);
  const decodeError = await page.getByTestId('image-error').textContent();
  check('损坏图片有提示', decodeError.includes('无法解码'), decodeError.trim());

  // 清空两类草稿
  await page.getByRole('tab', { name: /文字材料/ }).click();
  await page.locator('#material-text').fill('待清空的文字草稿');
  await page.getByRole('tab', { name: /截图材料/ }).click();
  await page.locator('#shot-text').fill('待清空的补录草稿');
  await page.getByRole('button', { name: '清空全部草稿' }).click();
  await page.getByRole('tab', { name: /文字材料/ }).click();
  const textCleared = (await page.locator('#material-text').inputValue()) === '';
  await page.getByRole('tab', { name: /截图材料/ }).click();
  const supplementCleared = (await page.locator('#shot-text').inputValue()) === '';
  check('清空移除两类草稿', textCleared && supplementCleared);

  // 键盘操作标签
  await page.locator('#tab-text').focus();
  await page.keyboard.press('ArrowRight');
  const activeId = await page.evaluate(() => document.activeElement?.id);
  const imageSelected = await page.locator('#tab-image').getAttribute('aria-selected');
  check('方向键切换标签', activeId === 'tab-image' && imageSelected === 'true', `active=${activeId}`);

  // ---------- 移动端 ----------
  await context.clearCookies();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/`);
  await page.screenshot({ path: path.join(SHOTS, '07-home-390.png'), fullPage: true });
  await page.getByRole('link', { name: '粘贴文字' }).click();
  await page.locator('#material-text').fill(materialText);
  await page.screenshot({ path: path.join(SHOTS, '08-workspace-text-390.png'), fullPage: true });
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  await page.screenshot({ path: path.join(SHOTS, '09-report-text-390.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/workspace`);
  await page.getByRole('tab', { name: /截图材料/ }).click();
  await page.locator('#shot-input').setInputFiles(files.png);
  await page.getByAltText('已选择的截图：fixture.png').waitFor();
  await page.locator('#shot-text').fill('截图显示：星芽训练营报名页，标价 299 元。');
  await page.screenshot({ path: path.join(SHOTS, '10-workspace-image-390.png'), fullPage: true });
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  await page.screenshot({ path: path.join(SHOTS, '11-report-image-390.png'), fullPage: true });

  await page.goto(`${BASE}/report?example=1`);
  await page.screenshot({ path: path.join(SHOTS, '12-example-390.png'), fullPage: true });

  // ---------- 可视化第一阶段 ----------
  async function openReportWith(text) {
    await page.goto(`${BASE}/workspace`);
    await page.locator('#material-text').fill(text);
    await page.getByRole('button', { name: '确认材料' }).click();
    await page.waitForURL('**/report');
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/`);
  const flowText = await page.getByTestId('home-money-flow').textContent();
  check('首页资金网络标注虚构演示', flowText.includes('虚构演示') && flowText.includes('与你的分析无关'));
  check('首页资金网络有四个角色节点', (await page.locator('.flow-node').count()) === 4);
  check('首页资金网络有多条路径', (await page.locator('.flow-path path').count()) >= 3);
  await page.locator('.flow-node').first().hover();
  check('悬停首页角色会压低无关路径', (await page.locator('.flow-path.is-dimmed').count()) > 0);
  await page.screenshot({ path: path.join(SHOTS, '13-home-flow-1440.png'), fullPage: true });

  await openReportWith('首月9.90元，次月起每月29.90元，连续包月。');
  check(
    '案例 A：KPI 预计总支出 338.80 元',
    (await page.getByTestId('kpi-total').textContent()).includes('338.80 元'),
  );
  check(
    '案例 A：环形图总额与首月占比',
    (await page.getByTestId('donut-total').textContent()).includes('338.80 元') &&
      (await page.getByTestId('donut-legend-rest').textContent()).includes('97.1%'),
  );
  check(
    '案例 A：趋势摘要为 338.80 元',
    (await page.getByTestId('trend-summary').textContent()).includes('338.80 元'),
  );
  await page.waitForTimeout(1200);
  const donutDash = await page.getByTestId('donut-segment-first').getAttribute('stroke-dasharray');
  check('环形图完成 900ms 绘制（不是 0 长度）', Boolean(donutDash) && !donutDash.startsWith('0 '), donutDash);

  await page.getByTestId('donut-segment-first').hover();
  await page.waitForTimeout(150);
  check(
    '悬停扇区后中心切换为当前构成',
    (await page.getByTestId('donut-active-value').textContent()).includes('9.90 元') &&
      (await page.getByTestId('donut-active-value').textContent()).includes('2.9%'),
  );
  check('环形图提供文字摘要', (await page.getByTestId('donut-summary').textContent()).includes('97.1%'));
  check(
    '环形图提供等价数据表',
    (await page.getByText('查看环形图数据表').count()) > 0 &&
      (await page.getByText('查看累计支出数据表').count()) > 0,
  );
  check(
    '扇区可键盘聚焦',
    await page.getByTestId('donut-segment-first').evaluate((element) => element.tabIndex === 0),
  );
  await page.getByTestId('donut-segment-rest').focus();
  await page.waitForTimeout(150);
  check(
    '键盘聚焦扇区同样切换中心信息',
    (await page.getByTestId('donut-active-value').textContent()).includes('328.90 元'),
  );
  await page.getByTestId('donut-legend-first').click();
  await page.waitForTimeout(200);
  check(
    '点击图例定位到首月原文',
    (await page.getByTestId('evidence-highlight').textContent()).includes('9.90元'),
  );
  await page.getByRole('button', { name: '返回结论' }).click();
  await page.screenshot({ path: path.join(SHOTS, '14-report-charts-1440.png'), fullPage: true });

  const trendBox = await page.getByTestId('trend-chart').locator('svg').boundingBox();
  if (trendBox) {
    await page.mouse.move(trendBox.x + trendBox.width * 0.78, trendBox.y + trendBox.height * 0.5);
  }
  check('趋势图悬停出现浮动提示', await page.locator('.chart-tooltip').isVisible());
  await page.locator('[data-testid="trend-slider"]').evaluate((element) => {
    element.value = '3';
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  check(
    '滑块切到 3 个月后总额同步为 69.70 元',
    (await page.getByTestId('kpi-total').textContent()).includes('69.70 元') &&
      (await page.getByTestId('estimate-formula').textContent()).includes('69.70 元'),
  );
  check('图表交互不产生网络请求', network.length === 0, network.join(' | ') || '0 条');

  await openReportWith('首月9.90元，次月起自动续费，价格见续费页，赠送价值100元课程。');
  check(
    '案例 B：总额保持未知',
    (await page.getByTestId('kpi-total').textContent()).includes('暂无法确定'),
  );
  check(
    '案例 B：不画环形图与趋势图',
    (await page.getByTestId('donut-chart').count()) === 0 &&
      (await page.getByTestId('trend-chart').count()) === 0 &&
      (await page.getByTestId('cost-blocked').isVisible()),
  );
  check(
    '案例 B：页面没有出现 1109.90',
    !(await page.locator('body').textContent()).includes('1109.90'),
  );

  await openReportWith('首月免费，次月起每月20元。');
  check(
    '案例 C：免费首月 12 个月 220.00 元',
    (await page.getByTestId('kpi-total').textContent()).includes('220.00 元') &&
      (await page.getByTestId('donut-total').textContent()).includes('220.00 元'),
  );
  check(
    '案例 C：首月 0 元只画一个扇区',
    (await page.getByTestId('estimate-first-month').textContent()).includes('0.00 元') &&
      (await page.locator('[data-testid^="donut-segment-"]').count()) === 1,
  );

  await openReportWith('通过小禾的专属链接购买，商品售价299元。');
  check(
    '案例 D：一次性消费不生成订阅面板',
    (await page.getByTestId('estimate-panel').count()) === 0 &&
      (await page.getByTestId('trend-chart').count()) === 0,
  );
  check(
    '案例 D：没有虚构佣金或分佣金额',
    !/佣金\s*[¥￥]?\s*\d/.test((await page.locator('body').textContent()) ?? ''),
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await openReportWith('首月9.90元，次月起每月29.90元，连续包月。');
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check('390px 报告页无横向溢出', mobileOverflow <= 0, `overflow=${mobileOverflow}px`);
  const mobileDonut = await page.getByTestId('donut-chart').boundingBox();
  const mobileTrend = await page.getByTestId('trend-chart').boundingBox();
  check(
    '390px 图表改为上下单列',
    Boolean(mobileDonut && mobileTrend) && mobileDonut.y + mobileDonut.height <= mobileTrend.y + 8,
  );
  await page.screenshot({ path: path.join(SHOTS, '15-report-charts-390.png'), fullPage: true });

  await page.setViewportSize({ width: 768, height: 900 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, '16-report-charts-768.png'), fullPage: true });
  const tabletOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check('768px 报告页无横向溢出', tabletOverflow <= 0, `overflow=${tabletOverflow}px`);

  await page.setViewportSize({ width: 320, height: 800 });
  await page.waitForTimeout(300);
  const narrowOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check('320px 报告页无横向溢出', narrowOverflow <= 0, `overflow=${narrowOverflow}px`);
  await page.screenshot({ path: path.join(SHOTS, '17-report-charts-320.png'), fullPage: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openReportWith('首月9.90元，次月起每月29.90元，连续包月。');
  const animationDuration = await page
    .locator('.kpi-card')
    .first()
    .evaluate((element) => getComputedStyle(element).animationDuration);
  check(
    '减少动态效果时动画时长接近 0',
    parseFloat(animationDuration) <= 0.011,
    animationDuration,
  );
  check(
    '减少动态效果时金额直接显示终值',
    (await page.getByTestId('kpi-total').textContent()).includes('338.80 元'),
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  const navTiming = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      dom: document.querySelectorAll('*').length,
      svg: document.querySelectorAll('svg').length,
      load: Math.round(nav ? nav.loadEventEnd : 0),
    };
  });
  check(
    '报告页 DOM 与 SVG 数量可控',
    navTiming.dom < 2500 && navTiming.svg < 20,
    JSON.stringify(navTiming),
  );
  check('本机首屏加载小于 3 秒', navTiming.load < 3000, `load=${navTiming.load}ms`);

  // ---------- 横向溢出 ----------
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const target of ['/', '/workspace', '/report', '/report?example=1']) {
      await page.goto(`${BASE}${target}`);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      check(`无横向溢出 ${target} @${width}px`, overflow <= 0, `overflow=${overflow}px`);
    }
  }

  // ---------- 网络与错误 ----------
  check('用户材料未发出网络请求', network.length === 0, network.join(' | ') || '0 条 fetch/xhr/外部请求');
  check('无控制台错误', consoleErrors.length === 0, consoleErrors.join(' | ') || '0 条');

  // ---------- 清空并开始新案例 ----------
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/workspace`);
  await page.locator('#material-text').fill('准备清空的案例材料。');
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  await page.getByRole('button', { name: '清空并开始新案例' }).click();
  await page.waitForURL('**/workspace');
  const resetText = await page.locator('#material-text').inputValue();
  const resetConfirmed = await page.evaluate(() => document.body.textContent.includes('准备清空的案例材料。'));
  check('清空并开始新案例移除材料', page.url().endsWith('/workspace') && resetText === '' && !resetConfirmed);
  await page.getByRole('link', { name: '材料回看' }).click();
  check('清空后回看页为空态', await page.getByRole('heading', { name: '暂无已确认材料' }).isVisible());

  // ---------- 确认失效 ----------
  await page.goto(`${BASE}/workspace`);
  await page.locator('#material-text').fill('文本 A：报名 199 元。');
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  await page.getByRole('button', { name: '返回修改' }).click();
  await page.locator('#material-text').fill('文本 B：报名 299 元。');
  await page.getByRole('link', { name: '材料回看' }).click();
  check(
    '修改文字后确认失效',
    await page.getByRole('heading', { name: '暂无已确认材料' }).isVisible(),
  );
  await page.getByRole('button', { name: '回工作台' }).click();
  check(
    '失效后文字草稿仍保留',
    (await page.locator('#material-text').inputValue()) === '文本 B：报名 299 元。',
  );
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  const reconfirmedText = await page.getByTestId('confirmed-text').textContent();
  check(
    '重新确认只显示文本 B',
    reconfirmedText.includes('文本 B') && !reconfirmedText.includes('文本 A'),
    reconfirmedText.trim(),
  );

  await page.goto(`${BASE}/workspace`);
  await page.getByRole('tab', { name: /截图材料/ }).click();
  await page.locator('#shot-input').setInputFiles(files.png);
  await page.getByAltText('已选择的截图：fixture.png').waitFor();
  await page.locator('#shot-text').fill('截图 A 的文字：199 元。');
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  const confirmedImageSrc = await page
    .getByAltText('本次提交的截图：fixture.png')
    .getAttribute('src');
  await page.getByRole('button', { name: '返回修改' }).click();
  await page.locator('#shot-input').setInputFiles(files.webp);
  await page.getByAltText('已选择的截图：fixture.webp').waitFor();
  check(
    '替换截图后释放已确认截图 URL',
    await page.evaluate((src) => window.__revoked.includes(src), confirmedImageSrc),
  );
  await page.getByRole('link', { name: '材料回看' }).click();
  check(
    '替换截图后确认失效',
    await page.getByRole('heading', { name: '暂无已确认材料' }).isVisible(),
  );
  await page.getByRole('button', { name: '回工作台' }).click();
  await page.locator('#shot-text').fill('截图 B 的文字：299 元。');
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  await page.locator('.preview-details summary').click();
  const staleTextCount = await page.getByText('截图 A 的文字：199 元。').count();
  check(
    '重新确认只显示截图 B 与本次文字',
    (await page.getByAltText('本次提交的截图：fixture.webp').isVisible()) &&
      (await page.getByTestId('confirmed-text').textContent()).includes('截图 B 的文字：299 元。') &&
      staleTextCount === 0,
  );
  await page.getByRole('button', { name: '返回修改' }).click();
  await page.getByRole('button', { name: '移除截图' }).click();
  await page.getByRole('link', { name: '材料回看' }).click();
  check(
    '移除已确认截图后进入空态',
    await page.getByRole('heading', { name: '暂无已确认材料' }).isVisible(),
  );

  await browser.close();
  await fs.rm(tmp, { recursive: true, force: true });

  const failed = results.filter((item) => !item.pass);
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
  if (failed.length > 0) {
    console.log('失败项：');
    for (const item of failed) console.log(`- ${item.name} ${item.detail}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
