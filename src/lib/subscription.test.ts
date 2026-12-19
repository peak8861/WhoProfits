import { describe, expect, it } from 'vitest';
import {
  analyzeSubscription,
  buildFormula,
  buildQuestions,
  buildRelationRows,
  computeTotalCents,
  findPayee,
  formatCents,
  toCents,
} from './subscription';

const MATERIAL_A =
  '轻舟学习会员，首月9.90元。页面标注收款方为轻舟数字服务中心。通过小禾专属链接开通。次月起按月自动续费，价格见续费页。';
const MATERIAL_B = '次月起每月29.90元，可随时关闭自动续费。';

function ready(text: string, assumption: number | null = null) {
  const analysis = analyzeSubscription(text, assumption);
  if (analysis.status !== 'ready') {
    throw new Error(`expected ready, got ${analysis.status}`);
  }
  return analysis;
}

describe('本地订阅试算', () => {
  it('只有首月价时明确算不出，并给出两个可复制问题', () => {
    const analysis = analyzeSubscription(MATERIAL_A);
    expect(analysis.status).toBe('insufficient');
    if (analysis.status !== 'insufficient') return;
    expect(analysis.firstMonth?.cents).toBe(990);
    expect(analysis.reasons.join('')).toContain('次月');
    expect(buildQuestions(analysis, MATERIAL_A)).toEqual([
      '次月起每月多少钱？',
      '最晚什么时候关闭才能避免下次扣款？',
    ]);
  });

  it('补充续费条款后按整数分算出 1/3/12 个月合计', () => {
    const analysis = ready(`${MATERIAL_A}\n${MATERIAL_B}`);
    expect(analysis.firstMonth.cents).toBe(990);
    expect(analysis.monthly.cents).toBe(2990);
    expect(computeTotalCents(analysis, 1).total).toBe(990);
    expect(computeTotalCents(analysis, 3).total).toBe(6970);
    expect(computeTotalCents(analysis, 12).total).toBe(33880);
    expect(buildFormula(analysis, 12)).toBe('9.90 ＋ 29.90 × 11 ＝ 338.80 元');
    expect(computeTotalCents(analysis, 12).remaining).toBe(32890);
  });

  it('续费价改为 19.90 后 12 个月合计随之变为 228.80', () => {
    const analysis = ready(
      `${MATERIAL_A}\n次月起每月19.90元，可随时关闭自动续费。`,
    );
    expect(computeTotalCents(analysis, 12).total).toBe(22880);
    expect(buildFormula(analysis, 12)).toBe('9.90 ＋ 19.90 × 11 ＝ 228.80 元');
  });

  it('删掉续费价后恢复“暂时算不出”', () => {
    const analysis = analyzeSubscription(
      `${MATERIAL_A}\n次月起按月自动续费，价格见续费页。`,
    );
    expect(analysis.status).toBe('insufficient');
  });

  it('零元首月按 0 元计入，不当作缺价', () => {
    const analysis = ready(
      '轻舟学习会员，首月0元。次月起每月29.90元，可随时关闭自动续费。',
    );
    expect(analysis.firstMonth.cents).toBe(0);
    expect(computeTotalCents(analysis, 12).total).toBe(32890);
    expect(buildFormula(analysis, 3)).toBe('0.00 ＋ 29.90 × 2 ＝ 59.80 元');
  });

  it('“首月免费”同样按零元处理', () => {
    const analysis = ready('轻舟学习会员，首月免费。次月起每月 29.9 元。');
    expect(analysis.firstMonth.cents).toBe(0);
    expect(computeTotalCents(analysis, 12).total).toBe(32890);
  });

  it('用户假设价只在缺价时参与试算，且不写进条款', () => {
    const text = `${MATERIAL_A}\n次月起按月自动续费，价格见续费页。`;
    const analysis = ready(text, 1990);
    expect(analysis.monthly).toEqual({ cents: 1990, span: null, source: 'assumption' });
    expect(text).not.toContain('19.90');
    expect(computeTotalCents(analysis, 12).total).toBe(22880);
  });

  it('补充条款已有价格时，假设价不参与', () => {
    const analysis = ready(`${MATERIAL_A}\n${MATERIAL_B}`, 1990);
    expect(analysis.monthly.cents).toBe(2990);
    expect(analysis.monthly.source).toBe('material');
  });

  it('同一续费价重复引用只计一次', () => {
    const analysis = ready(`${MATERIAL_A}\n${MATERIAL_B}\n${MATERIAL_B}`);
    expect(analysis.monthly.cents).toBe(2990);
    expect(computeTotalCents(analysis, 12).total).toBe(33880);
  });

  it.each([
    ['次月起每月29.90元，按季度扣款。', '计费周期'],
    ['次月起每月29.90元，年付可享优惠。', '年付'],
    ['首月9.90元，次月起每月低至29.90元。', '低至'],
    ['首月9.90元，前3个月19.90元，之后每月29.90元。', '阶梯'],
  ])('不支持的结构直接说明原因：%s', (supplement, keyword) => {
    const analysis = analyzeSubscription(`${MATERIAL_A}\n${supplement}`);
    expect(analysis.status).toBe('unsupported');
    if (analysis.status !== 'unsupported') return;
    expect(analysis.reasons.join('')).toContain(keyword);
  });

  it('续费价出现多个金额时不替你选择', () => {
    const analysis = analyzeSubscription(
      `${MATERIAL_A}\n次月起每月29.90元。另一处写次月起每月19.90元。`,
    );
    expect(analysis.status).toBe('unsupported');
    if (analysis.status !== 'unsupported') return;
    expect(analysis.reasons.join('')).toContain('19.90 元');
  });

  it('金额小数位超过两位时拒绝猜测', () => {
    const analysis = analyzeSubscription(
      '轻舟学习会员，首月9.90元。次月起每月29.900元。',
    );
    expect(analysis.status).toBe('unsupported');
    if (analysis.status !== 'unsupported') return;
    expect(analysis.reasons.join('')).toContain('无法辨认');
  });

  it('普通课程报名与年卡材料不强行出现月费卡', () => {
    expect(
      analyzeSubscription('云朵英语训练营，报名费 899 元，课程有效期 90 天。通过阿禾专属链接报名。')
        .status,
    ).toBe('not-applicable');
    expect(analyzeSubscription('柔光阅读器年卡，限时价 268 元。').status).toBe('not-applicable');
  });
});

describe('金额计费语义（A 轮回归）', () => {
  it('赠品金额不能顶替续费价：续费价未知时不报全年金额', () => {
    const analysis = analyzeSubscription(
      '首月9.90元，次月起按月自动续费，价格见续费页，赠送价值100元的课程。',
    );
    expect(analysis.status).toBe('insufficient');
    if (analysis.status !== 'insufficient') return;
    expect(analysis.firstMonth?.cents).toBe(990);
    expect(analysis.reasons.join('')).toContain('续费页');
    expect(analysis.reasons.join('')).toContain('次月');
  });

  it('赠品金额不参与正例试算：29.90 仍是 338.80', () => {
    const analysis = ready('首月9.90元，次月起每月29.90元，另赠价值100元的课程。');
    expect(analysis.monthly.cents).toBe(2990);
    expect(analysis.monthly.span?.quote).toBe('29.90元');
    expect(computeTotalCents(analysis, 12).total).toBe(33880);
    expect(buildFormula(analysis, 12)).toBe('9.90 ＋ 29.90 × 11 ＝ 338.80 元');
  });

  it('同一句式把续费价改为 19.90 后为 228.80', () => {
    const analysis = ready('首月9.90元，次月起每月19.90元，另赠价值100元的课程。');
    expect(analysis.monthly.cents).toBe(1990);
    expect(computeTotalCents(analysis, 12).total).toBe(22880);
    expect(buildFormula(analysis, 12)).toBe('9.90 ＋ 19.90 × 11 ＝ 228.80 元');
  });

  it('「或」并列两个续费价时提示多价，不报唯一年费', () => {
    const analysis = analyzeSubscription(
      '首月9.90元。次月起每月29.90元或39.90元，具体以续费页为准。',
    );
    expect(analysis.status).toBe('unsupported');
    if (analysis.status !== 'unsupported') return;
    const reason = analysis.reasons.join(' ');
    expect(reason).toContain('多个金额');
    expect(reason).toContain('29.90 元');
    expect(reason).toContain('39.90 元');
  });

  it('「第三个月起」分段调价时提示分段，不报唯一年费', () => {
    const analysis = analyzeSubscription(
      '首月9.90元，次月起每月29.90元，第三个月起每月39.90元。',
    );
    expect(analysis.status).toBe('unsupported');
    if (analysis.status !== 'unsupported') return;
    const reason = analysis.reasons.join(' ');
    expect(reason).toContain('分段');
    expect(reason).toContain('39.90 元');
  });

  it('「29.90元起」是起价，不当作固定续费价', () => {
    const analysis = analyzeSubscription('首月9.90元，次月起每月29.90元起。');
    expect(analysis.status).toBe('unsupported');
    if (analysis.status !== 'unsupported') return;
    const reason = analysis.reasons.join(' ');
    expect(reason).toContain('起');
    expect(reason).toContain('29.90 元');
  });

  it('英文逗号、换行与空格不改变计费语义', () => {
    const analysis = ready('首月9.90元, 次月起每月29.90元,\n另赠价值100元课程。');
    expect(analysis.monthly.cents).toBe(2990);
    expect(computeTotalCents(analysis, 12).total).toBe(33880);
  });

  it('押金、原价、券面额都不被当作续费价', () => {
    const analysis = ready(
      '首月9.90元，次月起每月29.90元，押金100元，原价199元，优惠券面额50元。',
    );
    expect(analysis.monthly.cents).toBe(2990);
    expect(computeTotalCents(analysis, 12).total).toBe(33880);
  });

  it('免费首月加赠品金额仍然只算真实续费价', () => {
    const analysis = ready('首月免费，次月起每月29.90元，另赠价值100元的课程。');
    expect(analysis.firstMonth.cents).toBe(0);
    expect(computeTotalCents(analysis, 12).total).toBe(32890);
  });
});

describe('金额换算', () => {
  it('整数分运算并固定两位显示', () => {
    expect(toCents('9.90')).toBe(990);
    expect(toCents('29.9')).toBe(2990);
    expect(toCents('0')).toBe(0);
    expect(toCents('1.999')).toBeNull();
    expect(toCents('abc')).toBeNull();
    expect(formatCents(6970)).toBe('69.70');
    expect(formatCents(33880)).toBe('338.80');
    expect(formatCents(0)).toBe('0.00');
  });
});

describe('关系与未知项', () => {
  it('收款方只取明示句，推广链接单独归为线索', () => {
    const analysis = analyzeSubscription(`${MATERIAL_A}\n${MATERIAL_B}`);
    const rows = buildRelationRows(`${MATERIAL_A}\n${MATERIAL_B}`, analysis);

    const payee = rows.find((row) => row.id === 'payee');
    expect(payee?.kind).toBe('charge');
    expect(payee?.value).toContain('轻舟数字服务中心');

    const promotion = rows.find((row) => row.id === 'promotion');
    expect(promotion?.kind).toBe('promotion');
    expect(promotion?.value).toContain('小禾');
    expect(promotion?.note).toContain('不能据此认定其收款或分佣');

    expect(rows.some((row) => row.id === 'commission' && row.kind === 'unknown')).toBe(true);
    expect(rows.some((row) => row.id === 'settlement' && row.kind === 'unknown')).toBe(true);
  });

  it('删除收款方整句后不从品牌名或推广者推断收款方', () => {
    const text = MATERIAL_A.replace('页面标注收款方为轻舟数字服务中心。', '');
    expect(findPayee(text)).toBeNull();

    const rows = buildRelationRows(text, analyzeSubscription(text));
    const payee = rows.find((row) => row.id === 'payee-unknown');
    expect(payee?.kind).toBe('unknown');
    expect(payee?.value).toContain('未知');

    const chargeValues = rows
      .filter((row) => row.kind === 'charge')
      .map((row) => row.value)
      .join(' ');
    expect(chargeValues).not.toContain('轻舟数字服务中心');
    expect(chargeValues).not.toContain('小禾');
  });
});
