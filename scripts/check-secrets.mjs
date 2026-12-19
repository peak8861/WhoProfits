import fs from 'node:fs/promises';
import path from 'node:path';

const DIST = path.resolve('dist');
const SRC = path.resolve('src');

// 客户端产物里绝不应该出现的服务端实现细节
const FORBIDDEN_IN_DIST = [
  'WHOPROFITS_LLM_BASE_URL',
  'chat/completions',
  'api.openai.com',
  'Authorization: Bearer',
];

const FORBIDDEN_IN_SRC = ['process.env', 'import.meta.env.WHOPROFITS'];

const results = [];

function check(name, condition, detail = '') {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

/** 收集当前进程里看起来是凭据的环境变量值 */
function collectSecretValues() {
  const secrets = [];
  for (const [key, value] of Object.entries(process.env)) {
    if (!value || value.length < 8) continue;
    if (!/(_KEY|_TOKEN|_SECRET|_API_KEY)$/i.test(key)) continue;
    secrets.push({ key, value });
  }
  return secrets;
}

async function main() {
  const distFiles = await walk(DIST);

  check('dist 构建产物存在', distFiles.length > 0, `${distFiles.length} 个文件`);

  const distTexts = await Promise.all(
    distFiles.map(async (file) => ({ file, text: await fs.readFile(file, 'utf8') })),
  );

  const secrets = collectSecretValues();
  if (secrets.length === 0) {
    check('当前环境没有可扫描的凭据值', true, '未设置 *_KEY / *_TOKEN / *_SECRET');
  } else {
    for (const secret of secrets) {
      const hits = distTexts.filter(({ text }) => text.includes(secret.value));
      check(
        `dist 不含 ${secret.key} 的值`,
        hits.length === 0,
        hits.length ? hits.map((hit) => path.relative(DIST, hit.file)).join(', ') : '未命中',
      );
    }
  }

  for (const needle of FORBIDDEN_IN_DIST) {
    const hits = distTexts.filter(({ text }) => text.includes(needle));
    check(
      `dist 不含「${needle}」`,
      hits.length === 0,
      hits.length ? hits.map((hit) => path.relative(DIST, hit.file)).join(', ') : '未命中',
    );
  }

  const srcFiles = await walk(SRC);
  const srcHits = [];
  for (const file of srcFiles) {
    const text = await fs.readFile(file, 'utf8');
    for (const needle of FORBIDDEN_IN_SRC) {
      if (text.includes(needle)) srcHits.push(`${path.relative(SRC, file)} → ${needle}`);
    }
  }
  check('src 前端源码不引用服务端环境变量', srcHits.length === 0, srcHits.join('; ') || '未命中');

  const skPattern = /sk-[A-Za-z0-9_-]{16,}/g;
  const keyLikeHits = distTexts.flatMap(({ file, text }) => {
    const found = text.match(skPattern) ?? [];
    return found.map((token) => `${path.relative(DIST, file)} → ${token.slice(0, 6)}…(${token.length} 字符)`);
  });
  check('dist 不含 sk- 形式的密钥字面量', keyLikeHits.length === 0, keyLikeHits.join('; ') || '未命中');

  const nameOnlyHits = distTexts.filter(({ text }) => text.includes('WHOPROFITS_LLM_API_KEY'));
  check(
    'dist 中出现的环境变量名仅为配置提示（不含取值）',
    nameOnlyHits.every(({ text }) => !text.includes('WHOPROFITS_LLM_API_KEY=')),
    nameOnlyHits.length ? nameOnlyHits.map(({ file }) => path.relative(DIST, file)).join(', ') : '未出现',
  );

  const serverFiles = distFiles.filter((file) => /server|\.mjs$/.test(path.relative(DIST, file)));
  check(
    'dist 不含服务端模块',
    serverFiles.length === 0,
    serverFiles.map((file) => path.relative(DIST, file)).join(', ') || '未命中',
  );

  const configProbe = distTexts.some(({ text }) => text.includes('/api/analyze'));
  check('dist 含同源接口路径 /api/analyze', configProbe, configProbe ? '已包含' : '未包含');

  const failed = results.filter((item) => !item.pass);
  console.log(`\n检查项：${results.length - failed.length}/${results.length} 通过`);
  if (failed.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
