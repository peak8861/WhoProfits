/**
 * 本地订阅试算：只读取确认稿里的字面条款，不调用模型。
 *
 * 设计边界：
 * - 金额一律换算成「分」后做整数运算，避免 9.90 × 11 的浮点误差；
 * - 只处理「首月 + 次月起按月」的单一订阅结构；
 * - 遇到年付、阶梯价、多套餐、价格冲突、周期不是自然月等情况直接说明原因，不猜、不硬拼全年；
 * - 同一标价重复出现只计一次；「用户假设」价格只在本地试算中使用，不写成条款。
 */

export type Span = { start: number; end: number; quote: string };

export type SubscriptionAnalysis =
  | { status: 'not-applicable' }
  | { status: 'unsupported'; reasons: string[] }
  | {
      status: 'insufficient';
      firstMonth: { cents: number; span: Span | null } | null;
      reasons: string[];
    }
  | {
      status: 'ready';
      firstMonth: { cents: number; span: Span | null };
      monthly: { cents: number; span: Span | null; source: 'material' | 'assumption' };
    };

export type RelationKind = 'charge' | 'promotion' | 'unknown';

export type RelationRow = {
  id: string;
  kind: RelationKind;
  label: string;
  value: string;
  note: string;
  span?: Span;
};

export const RELATION_LABEL: Record<RelationKind, string> = {
  charge: '收费安排',
  promotion: '推广线索',
  unknown: '未知项',
};

export const ESTIMATE_MONTHS = [1, 3, 12] as const;
export type EstimateMonths = (typeof ESTIMATE_MONTHS)[number];

const FIRST_RE = /首月|第一个月|第1个月/;
const MONTHLY_RE = /次月|续费|每月|按月|连续包月|自动续费/;
const FREE_FIRST_RE = /首月(?:免费|0\s*元|零元)/;
const AUTO_RENEW_RE = /自动续费|连续包月|自动扣款|按月自动/;

const YEAR_RE = /年付|年卡|包年|按年|每年|年度|一年期|年费/;
const OTHER_PERIOD_RE = /每季度|按季|季付|\/季|每季|每周|按周|周付|每两周|\/周|每半年|半年付|按半年|每\s*\d+\s*天|按天计费/;
const LADDER_RE =
  /阶梯|分段|前\s*\d+\s*个?月|第\s*(?:[三四五六七八九]|十[一二三四五六七八九]?|[3-9]|\d{2,})\s*个?月\s*(?:起|开始|之后|以后|后)|第\s*\d+\s*[-–—至]\s*\d+\s*个?月|满\s*\d+\s*减|第二件/;
const LOWEST_RE = /低至/;
const STARTING_RE = /(?:\d[\d,]*(?:\.\d+)?)\s*元\s*(?:\/\s*月)?\s*起(?:步)?|起价|起步价/;
/** 赠品、券面额、立减、原价、押金等金额只作背景，不能当作月费 */
const PROMO_CONTEXT_RE =
  /(?:赠送|赠品|赠|价值|面额|券额|券值|优惠券|代金券|立减|立省|减免|抵扣|原价|门市价|门店价|划线价|押金|定金|保证金|返现|红包|礼品|奖品)/;
/** 只写了“见续费页/以页面为准”，没有给出具体续费金额 */
const UNKNOWN_PRICE_RE =
  /(?:见|详见|查看|以)\s*[^。；，,\n]{0,8}(?:续费页|价目页|详情页|页面)[^。；，,\n]{0,4}(?:为准)?|价格详见|另行通知/;
const PACKAGE_RE = /套餐|基础版|升级版|标准版|高级版|尊享版|专业版/;
const COMMISSION_RE = /分佣|佣金|返佣|分成/;

const PAYEE_RE =
  /(?:收款方|收款主体|收款单位|收款账户)[^。；\n]{0,6}?[为是：:]\s*([\u4e00-\u9fa5A-Za-z0-9（）()·-]{2,30})/;
const PROMOTER_RE =
  /(?:通过|经由)\s*([\u4e00-\u9fa5A-Za-z0-9]{1,12}?)\s*(?:的)?专属(?:链接|邀请码|二维码)/;
const PROMOTER_FALLBACK_RE = /([\u4e00-\u9fa5]{1,6})专属(?:链接|邀请码|二维码)/;

const AMOUNT_SOURCE = /(?:[¥￥]\s*(\d[\d,]*(?:\.\d+)?))|(?:(\d[\d,]*(?:\.\d+)?)\s*元)/g;

/** 把“29.90”这样的十进制金额转成整数分；最多两位小数，超出返回 null */
export function toCents(raw: string): number | null {
  const value = raw.trim();
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, frac = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** 分转成固定两位的金额文本，例如 990 → "9.90" */
export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

type Sentence = { text: string; start: number };
type AmountToken = { cents: number | null; span: Span };

function scanSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  const pattern = /[^。；;，,!?！？\n]+/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match[0].trim().length === 0) continue;
    out.push({ text: match[0], start: match.index });
  }
  return out;
}

function scanAmounts(sentence: string, offset: number): AmountToken[] {
  const out: AmountToken[] = [];
  const pattern = new RegExp(AMOUNT_SOURCE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(sentence))) {
    const raw = (match[1] ?? match[2] ?? '').replace(/,/g, '');
    const quote = match[0];
    const start = offset + match.index;
    out.push({
      cents: toCents(raw),
      span: { start, end: start + quote.length, quote },
    });
  }
  return out;
}

function spanOf(sentence: Sentence, start: number, end: number): Span {
  return {
    start: sentence.start + start,
    end: sentence.start + end,
    quote: sentence.text.slice(start, end),
  };
}

function dedupeByStart(tokens: Array<{ cents: number; span: Span }>) {
  const seen = new Set<number>();
  return tokens.filter((token) => {
    if (seen.has(token.span.start)) return false;
    seen.add(token.span.start);
    return true;
  });
}

type PriceHit = { cents: number; span: Span };

/** 金额前面紧邻的赠品/券/原价/押金语境，只作背景说明，不能当作月费 */
function isPromotionAmount(sentenceText: string, relativeStart: number) {
  const window = sentenceText.slice(Math.max(0, relativeStart - 12), relativeStart);
  return PROMO_CONTEXT_RE.test(window);
}

function collectPrices(text: string) {
  const firsts: PriceHit[] = [];
  const monthlies: PriceHit[] = [];

  for (const sentence of scanSentences(text)) {
    const firstIndex = sentence.text.search(FIRST_RE);
    const monthlyIndex = sentence.text.search(MONTHLY_RE);
    if (firstIndex < 0 && monthlyIndex < 0) continue;

    const offsetOf = (item: AmountToken) => item.span.start - sentence.start;
    const amounts = scanAmounts(sentence.text, sentence.start).filter(
      (item): item is PriceHit =>
        item.cents !== null && !isPromotionAmount(sentence.text, offsetOf(item)),
    );

    if (firstIndex >= 0) {
      const free = FREE_FIRST_RE.exec(sentence.text);
      if (free) {
        firsts.push({
          cents: 0,
          span: spanOf(sentence, free.index, free.index + free[0].length),
        });
      } else {
        const end = monthlyIndex > firstIndex ? monthlyIndex : sentence.text.length;
        for (const item of amounts) {
          if (offsetOf(item) >= firstIndex && offsetOf(item) < end) firsts.push(item);
        }
      }
    }

    if (monthlyIndex >= 0) {
      const end = firstIndex > monthlyIndex ? firstIndex : sentence.text.length;
      for (const item of amounts) {
        if (offsetOf(item) >= monthlyIndex && offsetOf(item) < end) monthlies.push(item);
      }
    }
  }

  return {
    firsts: dedupeByStart(firsts),
    monthlies: dedupeByStart(monthlies),
  };
}

function uniqueCents(list: Array<{ cents: number }>) {
  return [...new Set(list.map((item) => item.cents))];
}

function detectUnsupported(text: string, amountUnreadable: boolean) {
  const reasons: string[] = [];
  if (LOWEST_RE.test(text)) {
    reasons.push('「低至」只是最低价提示，不能当作固定续费价。');
  }
  const starting = STARTING_RE.exec(text);
  if (starting) {
    const amount = /(\d[\d,]*(?:\.\d+)?)\s*元/.exec(starting[0]);
    const cents = amount ? toCents(amount[1].replace(/,/g, '')) : null;
    reasons.push(
      cents !== null
        ? `续费价写成「${formatCents(cents)} 元起」，「起」只表示起步价，不是固定金额。`
        : '续费价出现「起价」写法，只表示起步价，不是固定金额。',
    );
  }
  if (LADDER_RE.test(text)) {
    reasons.push('阶梯或分段价格涉及多次调价，本地试算不做合并。');
  }
  if (YEAR_RE.test(text)) {
    reasons.push('材料涉及年付或年卡；本地只按自然月相加，不把月费乘 12 硬拼成年费。');
  }
  if (OTHER_PERIOD_RE.test(text)) {
    reasons.push('计费周期不是自然月（出现按周、按季、半年或按天），无法与月费直接相加。');
  }
  if (amountUnreadable) {
    reasons.push('有金额无法辨认（小数位超过两位或写法不完整），不猜测具体数额。');
  }
  return reasons;
}

function notApplicable(text: string) {
  return !FIRST_RE.test(text) && !MONTHLY_RE.test(text);
}

export function analyzeSubscription(
  text: string,
  assumptionCents: number | null = null,
): SubscriptionAnalysis {
  if (notApplicable(text)) {
    return { status: 'not-applicable' };
  }

  const unreadable = scanSentences(text)
    .flatMap((sentence) => scanAmounts(sentence.text, sentence.start))
    .some((item) => item.cents === null);

  const { firsts, monthlies } = collectPrices(text);
  const reasons = detectUnsupported(text, unreadable);
  const firstValues = uniqueCents(firsts);
  const monthlyValues = uniqueCents(monthlies);

  if (firstValues.length > 1) {
    reasons.push(
      `首月价格出现多个金额（${firstValues.map((cents) => `${formatCents(cents)} 元`).join('、')}），本地不替你选择。`,
    );
  }
  if (monthlyValues.length > 1) {
    reasons.push(
      PACKAGE_RE.test(text)
        ? '材料同时出现多个套餐或多个续费价，无法确定按哪一个试算，本地不替你选择。'
        : `续费价出现多个金额（${monthlyValues.map((cents) => `${formatCents(cents)} 元`).join('、')}），可能是价格冲突，本地不做合并。`,
    );
  }

  if (reasons.length > 0) {
    return { status: 'unsupported', reasons };
  }

  const firstMonth = firsts[0] ?? null;
  let monthly: { cents: number; span: Span | null; source: 'material' | 'assumption' } | null = null;
  if (monthlies[0]) {
    monthly = { cents: monthlies[0].cents, span: monthlies[0].span, source: 'material' };
  } else if (assumptionCents !== null) {
    monthly = { cents: assumptionCents, span: null, source: 'assumption' };
  }

  if (!firstMonth || !monthly) {
    const gaps: string[] = [];
    if (!firstMonth) gaps.push('确认稿没有写首月多少钱。');
    if (!monthly) {
      gaps.push(
        UNKNOWN_PRICE_RE.test(text)
          ? '确认稿只写「以续费页为准」，次月起的具体续费价未知，本地不猜。'
          : '确认稿没有写次月起的续费价格。',
      );
    }
    return { status: 'insufficient', firstMonth, reasons: gaps };
  }

  return {
    status: 'ready',
    firstMonth,
    monthly,
  };
}

/** 计算所选月数的合计（首月 + 之后每月 × (月数 - 1)），全部使用整数分 */
export function computeTotalCents(
  analysis: Extract<SubscriptionAnalysis, { status: 'ready' }>,
  months: number,
) {
  const safeMonths = Math.max(1, Math.round(months));
  const total = analysis.firstMonth.cents + analysis.monthly.cents * (safeMonths - 1);
  const remaining = safeMonths > 1 ? analysis.monthly.cents * (safeMonths - 1) : 0;
  return { total, remaining, remainingMonths: safeMonths - 1 };
}

/** 第 month 个月的当月费用（分），month 从 1 开始；不参与任何模型计算 */
export function costAtMonth(
  analysis: Extract<SubscriptionAnalysis, { status: 'ready' }>,
  month: number,
) {
  if (!Number.isInteger(month) || month < 1) return 0;
  return month === 1 ? analysis.firstMonth.cents : analysis.monthly.cents;
}

/** 1..maxMonths 的当月费用与累计费用（分），供趋势图与数据表使用 */
export function buildCostSeries(
  analysis: Extract<SubscriptionAnalysis, { status: 'ready' }>,
  maxMonths = 12,
) {
  const points: Array<{ month: number; monthCents: number; cumulativeCents: number }> = [];
  let cumulative = 0;
  for (let month = 1; month <= maxMonths; month += 1) {
    const monthCents = costAtMonth(analysis, month);
    cumulative += monthCents;
    points.push({ month, monthCents, cumulativeCents: cumulative });
  }
  return points;
}

export function buildFormula(
  analysis: Extract<SubscriptionAnalysis, { status: 'ready' }>,
  months: number,
) {
  const { total } = computeTotalCents(analysis, months);
  const first = formatCents(analysis.firstMonth.cents);
  const monthly = formatCents(analysis.monthly.cents);
  if (months <= 1) {
    return `${first} 元（仅首月）`;
  }
  return `${first} ＋ ${monthly} × ${months - 1} ＝ ${formatCents(total)} 元`;
}

/** ≤2 个可复制问题，只根据确认稿中明确缺失或未写明的信息生成 */
export function buildQuestions(analysis: SubscriptionAnalysis, text: string): string[] {
  const questions: string[] = [];

  if (analysis.status === 'insufficient') {
    if (!analysis.firstMonth) questions.push('首月多少钱？');
    questions.push('次月起每月多少钱？');
  }
  if (AUTO_RENEW_RE.test(text)) {
    questions.push('最晚什么时候关闭才能避免下次扣款？');
  }
  if (findPromoter(text)) {
    questions.push('推广者是否从这笔费用中获得分成？');
  }

  return [...new Set(questions)].slice(0, 2);
}

function findNamed(text: string, pattern: RegExp): { value: string; span: Span } | null {
  const match = pattern.exec(text);
  if (!match) return null;
  return {
    value: match[1],
    span: { start: match.index, end: match.index + match[0].length, quote: match[0] },
  };
}

export function findPayee(text: string) {
  return findNamed(text, PAYEE_RE);
}

export function findPromoter(text: string) {
  const primary = findNamed(text, PROMOTER_RE);
  if (primary) return primary;
  return findNamed(text, PROMOTER_FALLBACK_RE);
}

/**
 * 关系行只连接材料明确写出的主体：
 * - 收款方必须有「收款方为/是/：」这类明示句，不从品牌名或推广者推断；
 * - 专属链接只作为推广线索，不画成收款方，也不默认存在分佣；
 * - 其余列成未知项。
 */
export function buildRelationRows(text: string, analysis: SubscriptionAnalysis): RelationRow[] {
  const rows: RelationRow[] = [];
  const payee = findPayee(text);
  const promoter = findPromoter(text);

  if (payee) {
    rows.push({
      id: 'payee',
      kind: 'charge',
      label: '收款方',
      value: `${payee.value}（确认稿写明）`,
      note: '只表示确认稿写明了收款方，不代表已核实实际到账或分账。',
      span: payee.span,
    });
  }

  if (analysis.status === 'ready') {
    rows.push({
      id: 'price',
      kind: 'charge',
      label: '收费安排',
      value: '首月价 + 次月起按月续费（金额见上方试算）',
      note: '按确认稿字面试算，可能还有未写明的优惠券、手续费或调价。',
    });
  } else if (analysis.status === 'insufficient' && analysis.firstMonth) {
    rows.push({
      id: 'price',
      kind: 'charge',
      label: '收费安排',
      value: '仅首月标价，续费价未写明',
      note: '只有首月标价，不能据此推算全年。',
    });
  }

  if (promoter) {
    rows.push({
      id: 'promotion',
      kind: 'promotion',
      label: '推广线索',
      value: `${promoter.value} 的专属链接`,
      note: '只说明开通入口带有推广标记，不能据此认定其收款或分佣。',
      span: promoter.span,
    });
  }

  if (!payee) {
    rows.push({
      id: 'payee-unknown',
      kind: 'unknown',
      label: '收款方',
      value: '未知（材料未写明）',
      note: '材料没有说明谁收款；不会从品牌名、页面标题或推广者推断收款方。',
    });
  }

  if (!COMMISSION_RE.test(text)) {
    rows.push({
      id: 'commission',
      kind: 'unknown',
      label: '分佣安排',
      value: '未知（材料未写比例或结算方式）',
      note: '专属链接本身不能证明存在分佣。',
    });
  }

  rows.push({
    id: 'settlement',
    kind: 'unknown',
    label: '实际到账与净利润',
    value: '未知（材料没有结算或收入凭证）',
    note: '页面标价不等于实际收款，也不等于任何一方利润。',
  });

  return rows;
}
