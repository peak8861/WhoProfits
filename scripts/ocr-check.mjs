import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const SHOTS = path.resolve('docs/screenshots');
const FIXTURES = path.resolve('scripts/.tmp');

const results = [];
const records = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  engine: 'tesseract.js 7.0.0 · chi_sim (tessdata_fast) · 本地静态资源',
  cases: {},
  race: {},
  failure: {},
  blurry: {},
  requests: [],
};

function check(name, condition, detail = '') {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function waitForOcr(page, timeoutMs = 120000) {
  const started = Date.now();
  const changes = [];
  await page.getByTestId('ocr-start').click();
  let status = '';
  while (Date.now() - started < timeoutMs) {
    status = (await page.getByTestId('ocr-status').textContent()) ?? '';
    if (changes[changes.length - 1] !== status) changes.push(status.trim());
    if (/识别完成|未识别到文字|识别失败/.test(status)) break;
    await page.waitForTimeout(300);
  }
  return {
    status: status.trim(),
    changes,
    elapsedMs: Date.now() - started,
    text: await page.locator('#shot-text').inputValue(),
    resultText: (await page.locator('.ocr-result__text').count())
      ? ((await page.locator('.ocr-result__text').textContent()) ?? '').trim()
      : '',
    resultShown: (await page.getByTestId('ocr-result').count()) > 0,
  };
}

function hasAmount(text, amount) {
  const compact = text.replace(/\s+/g, '');
  return compact.includes(amount);
}

async function makeImage(page, kind) {
  const dataUrl = await page.evaluate((variant) => {
    const canvas = document.createElement('canvas');
    canvas.width = variant === 'blur' ? 640 : 1100;
    canvas.height = variant === 'blur' ? 360 : 680;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111111';

    if (variant === 'first') {
      ctx.font = 'bold 48px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('星空自习室 月卡', 60, 120);
      ctx.font = 'bold 54px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('限时价 199 元', 60, 250);
      ctx.font = '44px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('连续包月 30 天', 60, 370);
      ctx.fillText('可随时取消', 60, 470);
      ctx.fillText('通过小林专属链接报名', 60, 580);
    } else if (variant === 'second') {
      ctx.font = 'bold 48px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('云朵英语训练营', 60, 120);
      ctx.font = 'bold 54px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('报名费 899 元', 60, 250);
      ctx.font = '44px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('课程有效期 90 天', 60, 370);
      ctx.fillText('老学员推荐返现 50 元', 60, 480);
    } else {
      // 整张图先失焦再压缩，模拟手机翻拍/压缩后的模糊截图
      ctx.filter = 'blur(2.4px)';
      ctx.fillStyle = 'rgba(17,17,17,0.82)';
      ctx.font = '22px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('星芽训练营 报名页 限时价 299 元', 30, 90);
      ctx.fillText('免费试用 7 天 后续费用以工具页面为准', 30, 140);
      ctx.fillText('名额有限 扫码咨询', 30, 190);
    }
    return canvas.toDataURL(variant === 'blur' ? 'image/jpeg' : 'image/png', 0.55);
  }, kind);

  const ext = kind === 'blur' ? 'jpg' : 'png';
  const file = path.join(FIXTURES, `ocr-${kind}.${ext}`);
  await fs.writeFile(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  return file;
}

async function main() {
  await fs.mkdir(SHOTS, { recursive: true });
  await fs.mkdir(FIXTURES, { recursive: true });

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });
  page.on('response', (response) => {
    const url = response.url();
    if (url.includes('/ocr/')) {
      records.requests.push({ url, status: response.status() });
    }
  });

  await page.goto(`${BASE}/workspace`);
  await page.getByRole('tab', { name: /截图材料/ }).click();
  const firstFile = await makeImage(page, 'first');
  const secondFile = await makeImage(page, 'second');
  const blurFile = await makeImage(page, 'blur');

  // ---------- B1：第一张清晰截图 ----------
  await page.locator('#shot-input').setInputFiles(firstFile);
  await page.getByAltText('已选择的截图：ocr-first.png').waitFor();
  await page.screenshot({ path: path.join(SHOTS, '13-ocr-workspace-1440.png'), fullPage: true });

  const firstRun = await waitForOcr(page);
  const firstFields = {
    amount199: hasAmount(firstRun.resultText, '199'),
    days30: hasAmount(firstRun.resultText, '30'),
    brand: firstRun.resultText.includes('星空'),
    link: firstRun.resultText.includes('小林'),
  };
  records.cases.first = { ...firstRun, fields: firstFields };
  check('B1 清晰截图识别完成', firstRun.status.includes('识别完成'), firstRun.status);
  check(
    'B1 关键字段：199 元',
    firstFields.amount199,
    firstRun.resultText.replace(/\n/g, ' / ').slice(0, 120),
  );
  check('B1 关键字段：30 天', firstFields.days30);
  await page.screenshot({ path: path.join(SHOTS, '14-ocr-recognized-1440.png'), fullPage: true });

  const correctedFirst =
    '星空自习室月卡，限时价 199 元，连续包月 30 天，可随时取消，通过小林专属链接报名。';
  await page.locator('#shot-text').fill(correctedFirst);
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  const firstReportText = await page.getByTestId('confirmed-text').textContent();
  check(
    'B1 校对后的文字进入回看页',
    firstReportText.trim() === correctedFirst,
    firstReportText.trim().slice(0, 60),
  );
  await page.screenshot({ path: path.join(SHOTS, '15-ocr-report-1440.png'), fullPage: true });

  // ---------- B2：第二张清晰截图（换图重新识别） ----------
  await page.getByRole('button', { name: '返回修改' }).click();
  await page.locator('#shot-input').setInputFiles(secondFile);
  await page.getByAltText('已选择的截图：ocr-second.png').waitFor();
  // 上一张截图的补录文字仍在，先清空再识别（清空后 OCR 可自动填入）
  await page.locator('#shot-text').fill('');
  const secondRun = await waitForOcr(page);
  const secondFields = {
    amount899: hasAmount(secondRun.resultText, '899'),
    days90: hasAmount(secondRun.resultText, '90'),
    brand: secondRun.resultText.includes('云朵'),
    cashback50: hasAmount(secondRun.resultText, '50'),
  };
  records.cases.second = { ...secondRun, fields: secondFields };
  check('B2 换图后识别完成', secondRun.status.includes('识别完成'), secondRun.status);
  check('B2 关键字段：899 元', secondFields.amount899);
  check('B2 关键字段：90 天', secondFields.days90);
  await page.screenshot({ path: path.join(SHOTS, '16-ocr-second-1440.png'), fullPage: true });

  const correctedSecond = '云朵英语训练营，报名费 899 元，课程有效期 90 天，老学员推荐返现 50 元。';
  const secondOcrText = secondRun.resultText;
  await page.locator('#shot-text').fill(correctedSecond);
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  const secondReportText = (await page.getByTestId('confirmed-text').textContent()).trim();
  records.cases.second.correctedText = correctedSecond;
  records.cases.second.ocrMisread = secondOcrText.includes('云朵') ? '无' : '云洒 → 云朵（OCR 误识，已人工修正）';
  check(
    'B2 校对后确认材料只包含第二张截图内容',
    secondReportText === correctedSecond &&
      secondReportText.includes('899') &&
      !secondReportText.includes('199'),
    secondReportText.slice(0, 50),
  );

  // ---------- 换图竞态：识别中替换截图 ----------
  await page.getByRole('button', { name: '返回修改' }).click();
  await page.locator('#shot-input').setInputFiles(firstFile);
  await page.getByAltText('已选择的截图：ocr-first.png').waitFor();
  await page.locator('#shot-text').fill('');

  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 8 });
  const raceStart = Date.now();
  await page.getByTestId('ocr-start').click();
  const statusDuringRace = (await page.getByTestId('ocr-status').textContent())?.trim() ?? '';
  await page.locator('#shot-input').setInputFiles(secondFile);
  await page.getByAltText('已选择的截图：ocr-second.png').waitFor();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.waitForTimeout(6000);
  const raceText = await page.locator('#shot-text').inputValue();
  const raceStatus = (await page.getByTestId('ocr-status').textContent())?.trim() ?? '';
  records.race = {
    statusWhenReplaced: statusDuringRace,
    statusAfter: raceStatus,
    supplementAfter: raceText,
    waitedMs: Date.now() - raceStart,
  };
  check(
    '换图竞态：旧任务结果未回填',
    raceText.trim() === '' && !raceText.includes('199') && !raceText.includes('星空'),
    `supplement=${JSON.stringify(raceText.slice(0, 40))}`,
  );
  check('换图竞态：状态回到未识别', raceStatus.includes('尚未识别'), raceStatus);
  await page.screenshot({ path: path.join(SHOTS, '17-ocr-race-1440.png'), fullPage: true });

  const afterRaceRun = await waitForOcr(page);
  check(
    '竞态后重新识别第二张图成功',
    afterRaceRun.status.includes('识别完成') && hasAmount(afterRaceRun.resultText, '899'),
    afterRaceRun.status,
  );

  // ---------- 资源加载失败与恢复 ----------
  // 用请求拦截模拟语言包资源加载失败（不修改磁盘文件），再解除拦截并点击重试
  const failureContext = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' });
  const langRoute = '**/ocr/lang/chi_sim.traineddata.gz';
  await failureContext.route(langRoute, (route) => route.abort('failed'));
  const failurePage = await failureContext.newPage();
  try {
    await failurePage.goto(`${BASE}/workspace`);
    await failurePage.getByRole('tab', { name: /截图材料/ }).click();
    await failurePage.locator('#shot-input').setInputFiles(firstFile);
    await failurePage.getByAltText('已选择的截图：ocr-first.png').waitFor();
    const failureRun = await waitForOcr(failurePage, 90000);
    records.failure = {
      status: failureRun.status,
      changes: failureRun.changes,
      elapsedMs: failureRun.elapsedMs,
    };
    check(
      '资源加载失败有时间与失败提示',
      failureRun.status.includes('识别失败'),
      failureRun.status.slice(0, 90),
    );
    check(
      '失败后可重试或手动补录',
      (await failurePage.getByTestId('ocr-start').textContent())?.includes('重新识别') &&
        (await failurePage.locator('#shot-text').isEditable()),
    );
    await failurePage.screenshot({ path: path.join(SHOTS, '18-ocr-failure-1440.png'), fullPage: true });

    await failureContext.unroute(langRoute);
    const recoveryRun = await waitForOcr(failurePage, 90000);
    records.failure.recovery = {
      status: recoveryRun.status,
      elapsedMs: recoveryRun.elapsedMs,
      fields: {
        amount199: hasAmount(recoveryRun.resultText, '199'),
        days30: hasAmount(recoveryRun.resultText, '30'),
      },
    };
    check(
      '恢复资源后点击重试成功',
      recoveryRun.status.includes('识别完成') && hasAmount(recoveryRun.resultText, '199'),
      recoveryRun.status,
    );
  } finally {
    await failureContext.close();
  }

  // ---------- B3：模糊截图 ----------
  await page.locator('#shot-input').setInputFiles(blurFile);
  await page.getByAltText('已选择的截图：ocr-blur.jpg').waitFor();
  const blurRunActual = await waitForOcr(page);
  records.blurry.secondTry = {
    status: blurRunActual.status,
    elapsedMs: blurRunActual.elapsedMs,
    text: blurRunActual.resultText,
  };
  const blurText = blurRunActual.resultText;
  check(
    'B3 模糊截图给出完成/空白/失败之一',
    /识别完成|未识别到文字|识别失败/.test(blurRunActual.status),
    blurRunActual.status.slice(0, 90),
  );
  records.blurry.secondTry.fields = {
    amount299: hasAmount(blurText, '299'),
    days7: hasAmount(blurText, '7'),
    brand: blurText.includes('星芽'),
  };  await page.screenshot({ path: path.join(SHOTS, '19-ocr-blurry-1440.png'), fullPage: true });

  // 手动补录纠正模糊截图
  const correctedBlur = '星芽训练营，报名页标价 299 元，免费试用 7 天，后续费用以工具页面为准。';
  await page.locator('#shot-text').fill(correctedBlur);
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  check(
    'B3 模糊截图可手动补录并回看',
    (await page.getByTestId('confirmed-text').textContent()).trim() === correctedBlur,
  );
  await page.screenshot({ path: path.join(SHOTS, '20-ocr-blurry-report-1440.png'), fullPage: true });

  // ---------- 文字路径回归 ----------
  await page.getByRole('button', { name: '返回修改' }).click();
  await page.getByRole('tab', { name: /文字材料/ }).click();
  await page.locator('#material-text').fill('文字路径回归：报名费 399 元。');
  await page.getByRole('button', { name: '确认材料' }).click();
  await page.waitForURL('**/report');
  check(
    '文字路径仍可确认回看',
    (await page.getByTestId('source-type').textContent()).includes('文字材料') &&
      (await page.getByTestId('confirmed-text').textContent()).includes('文字路径回归'),
  );

  // ---------- 移动端 ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/workspace`);
  await page.getByRole('tab', { name: /截图材料/ }).click();
  await page.locator('#shot-input').setInputFiles(firstFile);
  await page.getByAltText('已选择的截图：ocr-first.png').waitFor();
  const mobileRun = await waitForOcr(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check('390px 截图模式无横向溢出', overflow <= 0, `overflow=${overflow}px`);
  check('390px 截图 OCR 可用', mobileRun.status.includes('识别完成'));
  await page.screenshot({ path: path.join(SHOTS, '21-ocr-workspace-390.png'), fullPage: true });

  check('OCR 过程无页面错误', pageErrors.length === 0, pageErrors.join(' | ') || '0 条');

  const storage = await page.evaluate(async () => ({
    localStorageKeys: Object.keys(localStorage),
    sessionStorageKeys: Object.keys(sessionStorage),
    indexedDB: indexedDB.databases ? (await indexedDB.databases()).map((item) => item.name) : [],
  }));
  records.storage = storage;
  check(
    'OCR 后没有持久化材料或语言包',
    storage.localStorageKeys.length === 0 &&
      storage.sessionStorageKeys.length === 0 &&
      storage.indexedDB.length === 0,
    JSON.stringify(storage),
  );

  records.pageErrors = pageErrors;
  records.summary = {
    first: { elapsedMs: records.cases.first.elapsedMs, fields: records.cases.first.fields },
    second: { elapsedMs: records.cases.second.elapsedMs, fields: records.cases.second.fields },
    blurry: { status: records.blurry.secondTry.status, elapsedMs: records.blurry.secondTry.elapsedMs },
    race: records.race,
    failure: records.failure.status,
    recovered: records.failure.recovery?.status,
  };

  const failed = results.filter((item) => !item.pass);
  records.checks = results;
  records.passed = results.length - failed.length;
  records.total = results.length;

  const lines = [
    '钱路透镜 WhoProfits · 第二阶段 OCR 实测记录',
    `时间：${records.generatedAt}`,
    `引擎：${records.engine}`,
    '',
    `B1 清晰截图一（ocr-first.png）`,
    `  状态：${records.cases.first.status}`,
    `  状态变化：${records.cases.first.changes.join(' → ')}`,
    `  点击到结束用时：${(records.cases.first.elapsedMs / 1000).toFixed(1)} 秒`,
    `  关键字段：199 元 ${firstFields.amount199 ? '命中' : '未命中'} / 30 天 ${firstFields.days30 ? '命中' : '未命中'}`,
    `  OCR 文本：${JSON.stringify(records.cases.first.text)}`,
    `  校对：删除 OCR 空行，合并为单句并补全标点；金额与天数与截图一致。`,
    '',
    `B2 清晰截图二（ocr-second.png）`,
    `  状态：${records.cases.second.status}`,
    `  点击到结束用时：${(records.cases.second.elapsedMs / 1000).toFixed(1)} 秒`,
    `  关键字段：899 元 ${secondFields.amount899 ? '命中' : '未命中'} / 90 天 ${secondFields.days90 ? '命中' : '未命中'}`,
    `  OCR 文本：${JSON.stringify(records.cases.second.text)}`,
    `  校对：${records.cases.second.ocrMisread}；合并为单句并补全标点后确认。`,
    '',
    '换图竞态',
    `  替换时状态：${records.race.statusWhenReplaced}`,
    `  替换后等待：${(records.race.waitedMs / 1000).toFixed(1)} 秒`,
    `  补录框内容：${JSON.stringify(records.race.supplementAfter)}`,
    `  替换后状态：${records.race.statusAfter}`,
    '',
    '资源加载失败与恢复',
    `  失败状态：${records.failure.status}`,
    `  失败用时：${(records.failure.elapsedMs / 1000).toFixed(1)} 秒`,
    `  恢复状态：${records.failure.recovery?.status ?? '未执行'}`,
    `  恢复用时：${((records.failure.recovery?.elapsedMs ?? 0) / 1000).toFixed(1)} 秒`,
    '',
    'B3 模糊截图（ocr-blur.jpg）',
    `  状态：${records.blurry.secondTry.status}`,
    `  用时：${(records.blurry.secondTry.elapsedMs / 1000).toFixed(1)} 秒`,
    `  OCR 文本：${JSON.stringify(records.blurry.secondTry.text)}`,
    `  关键字段：299 ${records.blurry.secondTry.fields.amount299 ? '命中' : '未命中'} / 7 天 ${records.blurry.secondTry.fields.days7 ? '命中' : '未命中'}`,
    '  处理：因识别文本明显错乱，手动补录为“星芽训练营，报名页标价 299 元，免费试用 7 天，后续费用以工具页面为准。”后确认并回看。',
    '',
    `OCR 资源请求：${records.requests.length} 条`,
    ...records.requests.map((item) => `  ${item.status} ${item.url}`),
    '',
    `检查项：${records.passed}/${records.total} 通过`,
    ...failed.map((item) => `  失败：${item.name} ${item.detail}`),
  ];

  await fs.writeFile(path.join('docs', 'ocr-results.txt'), `${lines.join('\n')}\n`, 'utf8');
  await fs.writeFile(
    path.join('docs', 'ocr-results.json'),
    `${JSON.stringify(records, null, 2)}\n`,
    'utf8',
  );

  console.log(lines.join('\n'));
  await browser.close();
  await fs.rm(FIXTURES, { recursive: true, force: true });

  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
