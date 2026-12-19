import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const OUT = path.resolve('docs');

const TEXT_MARKER = 'USER-MATERIAL-TEXT-7788';
const SHOT_MARKER = 'USER-MATERIAL-SHOT-9911';

function describe(event) {
  return {
    method: event.request.method,
    url: event.request.url,
    resourceType: event.type,
    initiator: event.initiator?.type ?? 'unknown',
    postData: event.request.postData ?? null,
  };
}

async function main() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'whoprofits-net-'));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);

  let records = [];
  const webSockets = [];
  cdp.on('Network.requestWillBeSent', (event) => records.push(describe(event)));
  cdp.on('Network.webSocketCreated', (event) => webSockets.push(event.url));
  await cdp.send('Network.enable');

  // 基线：先完成页面加载，再清空记录（等价于 DevTools 里点击清空）
  await page.goto(`${BASE}/workspace`);
  await page.waitForLoadState('networkidle');
  records = [];

  // 步骤 1：文字材料提交
  await page.locator('#material-text').fill(`${TEXT_MARKER} 星芽训练营，报名页标价 299 元。`);
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  await page.getByRole('heading', { name: '已确认材料' }).waitFor();
  await page.waitForTimeout(300);
  const textRecords = [...records];
  records = [];

  // 步骤 2：截图材料提交（站内导航，不触发整页刷新）
  await page.getByRole('link', { name: '工作台' }).click();
  await page.getByRole('heading', { name: '整理一份宣传材料' }).waitFor();
  await page.getByRole('tab', { name: /截图材料/ }).click();

  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 280;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f4eee2';
    ctx.fillRect(0, 0, 480, 280);
    ctx.fillStyle = '#1f5c48';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('screenshot 299', 28, 80);
    return canvas.toDataURL('image/png');
  });
  const shotFile = path.join(tmp, 'network-check.png');
  await fs.writeFile(shotFile, Buffer.from(dataUrl.split(',')[1], 'base64'));

  await page.locator('#shot-input').setInputFiles(shotFile);
  await page.getByAltText('已选择的截图：network-check.png').waitFor();
  await page.locator('#shot-text').fill(`${SHOT_MARKER} 截图显示：报名页标价 299 元。`);
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  await page.getByRole('heading', { name: '已确认材料' }).waitFor();
  await page.waitForTimeout(300);
  const shotRecords = [...records];

  const storage = await page.evaluate(() => ({
    localStorageKeys: Object.keys(localStorage),
    sessionStorageKeys: Object.keys(sessionStorage),
  }));
  const idbDatabases = await page.evaluate(async () => {
    if (!indexedDB.databases) return [];
    const databases = await indexedDB.databases();
    return databases.map((item) => item.name);
  });

  const all = [...textRecords, ...shotRecords];
  const baseOrigin = new URL(BASE).origin;
  const isLocalOrBlob = (url) =>
    url.startsWith('blob:') || url.startsWith('data:') || url.startsWith(baseOrigin);
  const suspicious = all.filter(
    (item) => item.method !== 'GET' || !isLocalOrBlob(item.url),
  );
  const markers = [TEXT_MARKER, SHOT_MARKER].flatMap((marker) => [marker, encodeURIComponent(marker)]);
  const containsMarker = all.some(
    (item) =>
      markers.some((marker) => item.url.includes(marker)) ||
      markers.some((marker) => (item.postData ?? '').includes(marker)),
  );
  const blobCount = all.filter((item) => item.url.startsWith('blob:')).length;
  const sameOriginCount = all.filter((item) => item.url.startsWith(baseOrigin)).length;
  const externalCount = all.filter((item) => !isLocalOrBlob(item.url)).length;

  const lines = [
    '钱路透镜 WhoProfits · 用户材料网络发送复核',
    `时间：${new Date().toISOString()}`,
    '浏览器：本机 Chrome（playwright-core channel=chrome，headless）',
    '数据源：Chrome DevTools Protocol Network 域（Network.requestWillBeSent），即 DevTools Network 面板展示的底层事件',
    `基线：打开 ${BASE}/workspace 完成加载后清空记录（等价于 DevTools 点击清空）`,
    '',
    '步骤 1 · 文字材料',
    `  - 输入包含标记 ${TEXT_MARKER} 的文字并点击“确认材料”`,
    `  - 记录到请求：${textRecords.length} 条`,
    ...textRecords.map((item) => `    ${item.method} ${item.resourceType} ${item.url}`),
    '',
    '步骤 2 · 截图材料（站内导航进入工作台）',
    `  - 选择 PNG 截图，补录包含标记 ${SHOT_MARKER} 的文字并点击“确认材料”`,
    `  - 记录到请求：${shotRecords.length} 条`,
    ...shotRecords.map((item) => `    ${item.method} ${item.resourceType} ${item.url}`),
    '',
    `WebSocket：${webSockets.length} 个`,
    `请求构成：本地 blob 预览 ${blobCount} 条、同源静态资源 ${sameOriginCount} 条、外部域名 ${externalCount} 条`,
    `非 GET / 非本地请求：${suspicious.length} 条`,
    `请求 URL 或请求体包含用户材料标记：${containsMarker ? '是' : '否'}`,
    `localStorage 键：${JSON.stringify(storage.localStorageKeys)}`,
    `sessionStorage 键：${JSON.stringify(storage.sessionStorageKeys)}`,
    `IndexedDB 数据库：${JSON.stringify(idbDatabases)}`,
    '',
    `结论：${suspicious.length === 0 && !containsMarker && webSockets.length === 0 ? `文字与截图提交过程没有向外部发送任何请求，用户材料未离开浏览器；${all.length} 条记录均为本机 blob 预览或同源 favicon 加载。` : '发现可疑请求，见上方明细。'}`,
  ];

  await fs.mkdir(OUT, { recursive: true });
  await fs.writeFile(path.join(OUT, 'network-check.txt'), `${lines.join('\n')}\n`, 'utf8');
  await fs.writeFile(
    path.join(OUT, 'network-check.json'),
    `${JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        textFlow: textRecords,
        imageFlow: shotRecords,
        webSockets,
        storage,
        idbDatabases,
        suspicious,
        containsMarker,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  console.log(lines.join('\n'));
  if (suspicious.length > 0 || containsMarker || webSockets.length > 0) {
    process.exitCode = 1;
  }

  await browser.close();
  await fs.rm(tmp, { recursive: true, force: true });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
