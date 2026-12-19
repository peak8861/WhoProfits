import { describe, expect, it } from 'vitest';
import html from '../../deliverables/offline-demo.html?raw';
import { analyzeSubscription } from './subscription';

/**
 * 离线单文件里的「本地规则」是 src/lib/subscription.ts 的手工镜像。
 * 这里直接执行镜像代码，逐条比对分析结果，避免两处规则漂移。
 */
const start = html.indexOf('  var FIRST_RE');
const end = html.indexOf('  /* ---------- 人工示例');
const rules = start >= 0 && end > start ? html.slice(start, end) : '';

type OfflineApi = {
  analyzeSubscription: (text: string, assumption?: number | null) => unknown;
};

function loadOfflineRules(): OfflineApi {
  return new Function(`${rules}\nreturn { analyzeSubscription: analyzeSubscription };`)() as OfflineApi;
}

const CASES: Array<[string, number | null]> = [
  ['首月9.90元，次月起按月自动续费，价格见续费页，赠送价值100元的课程。', null],
  ['首月9.90元，次月起每月29.90元，另赠价值100元的课程。', null],
  ['首月9.90元，次月起每月19.90元，另赠价值100元的课程。', 1990],
  ['首月9.90元。次月起每月29.90元或39.90元，具体以续费页为准。', null],
  ['首月9.90元，次月起每月29.90元，第三个月起每月39.90元。', null],
  ['首月9.90元，次月起每月29.90元起。', null],
  ['首月9.90元, 次月起每月29.90元,\n另赠价值100元课程。', null],
  ['首月9.90元，次月起每月29.90元，押金100元，原价199元，优惠券面额50元。', null],
  ['首月免费，次月起每月29.90元，另赠价值100元的课程。', null],
  ['首月0元。次月起每月29.90元，可随时关闭自动续费。', null],
  ['首月9.90元。次月起按月自动续费，价格见续费页。', 1990],
  ['首月9.90元，前3个月19.90元，之后每月29.90元。', null],
  ['首月9.90元，次月起每月29.90元，年付可享优惠。', null],
  ['次月起每月29.90元，按季度扣款。', null],
  ['云朵英语训练营，报名费 899 元，课程有效期 90 天。', null],
];

describe('离线备用版与完整版的本地规则一致', () => {
  it('能定位到离线页面里的规则片段', () => {
    expect(rules.length).toBeGreaterThan(2000);
  });

  it.each(CASES)('结果与 src/lib/subscription.ts 一致：%s', (text, assumption) => {
    const offline = loadOfflineRules();
    expect(offline.analyzeSubscription(text, assumption)).toEqual(
      analyzeSubscription(text, assumption),
    );
  });
});
