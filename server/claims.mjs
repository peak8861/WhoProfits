/**
 * 服务端「结论复核」：在结构/引用校验之后，对高风险主张做可解释的确定性检查。
 *
 * 目标：确认稿只写「页面写了什么」，不能据此断言「已经发生什么」。
 * 本模块只做保守降级（转为未知并给出缺口与查证问题），不编造新事实，
 * 也不把所有结论一律降为未知。
 */

export const FACT_TYPES = {
  price: '标价',
  payment: '实际付款',
  'commission-agreement': '分佣约定',
  'commission-settlement': '实际到账',
  'refund-promise': '退款承诺',
  'refund-actual': '实际退款',
  action: '报名/下单路径',
  other: '其他',
};

export const FACT_TYPE_LABELS = FACT_TYPES;

const COMPLETION =
  /(已经|已|业已|已实际|已成功)[^，。；！？]{0,6}(支付|付款|转账|到账|入账|收取|收到|结算|退款|退费|报名|注册|下单|购买|开通|成交)/;
const NEGATED = /(未|没有|尚未|不曾|并未|拒绝)(支付|付款|转账|到账|入账|收取|收到|结算|退款|退费|报名|注册|下单)/;
const RATIO = /(\d+(?:\.\d+)?)\s*[%％]/;
const MONEY = /(\d+(?:\.\d+)?)\s*元/g;
const COMMISSION = /(佣金|分佣|返佣|返点|分成|提成)/;
const REFUND = /(退款|退费)/;
const ACTION = /(报名|下单|注册|开通|购买)/;
const AGREEMENT = /(协议|合同|约定|条款|写明|规定)/;
const ACTOR_ACTION = /(有人|用户|学员|消费者|买家|客户|商家|平台).{0,8}(报名|下单|付款|支付|购买|入账|收款|退款)/;

function unique(values) {
  return [...new Set(values)];
}

export function detectFactType(claim) {
  if (COMMISSION.test(claim)) {
    if (COMPLETION.test(claim) || /(到账|结算|收取)/.test(claim)) return 'commission-settlement';
    return 'commission-agreement';
  }
  if (REFUND.test(claim)) {
    return COMPLETION.test(claim) ? 'refund-actual' : 'refund-promise';
  }
  if (ACTION.test(claim)) {
    return COMPLETION.test(claim) ? 'payment' : 'action';
  }
  if (/(\d+(?:\.\d+)?)\s*元/.test(claim)) return 'price';
  return 'other';
}

function conservativeRestatement(statement, quotes, reasons) {
  const claim = statement.claim;
  if (COMMISSION.test(claim) || RATIO.test(claim)) {
    return {
      claim: '佣金比例与实际到账情况未知',
      gap: '确认稿只出现专属链接或报名路径，没有佣金比例、结算周期、收款凭证或结算单据。',
      question: '是否有推广协议、结算单或收款记录，可以证明比例与实际到账？',
    };
  }
  if (REFUND.test(claim)) {
    return {
      claim: '实际退款是否发生、何时到账未知',
      gap: '确认稿只有退款承诺，没有退款申请、退款金额、到账时间或退款条件。',
      question: '是否有退款记录、到账凭证或条款原文，可以证明实际退款？',
    };
  }
  if (ACTION.test(claim) || /(入账|收款)/.test(claim)) {
    return {
      claim: '是否有人已经报名、付款或成交未知',
      gap: '确认稿只说明报名路径或价格，没有报名记录、订单、付款或入账凭证。',
      question: '是否有报名记录、订单号、付款凭证或对账单？',
    };
  }
  return {
    claim: '确认稿不足以证明该动作已经发生',
    gap: `确认稿只写到“${quotes[0]?.quote ?? ''}”，没有完成记录或凭证。${reasons.join('；')}`,
    question: '是否有能证明该动作已经发生的记录或凭证？',
  };
}

const PRICE_FIRST = /首月|第一个月|第1个月/;
const PRICE_MONTHLY = /次月|每月|按月|月费|续费|连续包月|自动续费/;
const PRICE_YEARLY = /年付|年卡|包年|按年|每年|年度|一年期|年费/;
const PRICE_OTHER_PERIOD = /每季度|按季|季付|每周|按周|周付|每半年|半年付|按天/;
const PROMO_AMOUNT =
  /(?:赠送|赠品|赠|价值|面额|券额|券值|优惠券|代金券|立减|立省|减免|抵扣|原价|门市价|门店价|划线价|押金|定金|保证金|返现|红包|礼品|奖品)/;

/** 同一套餐的价格冲突只在同一计费位置内比较：首月、续费、年付各自成立 */
function pricePosition(segment) {
  if (PRICE_FIRST.test(segment)) return 'first';
  if (PRICE_MONTHLY.test(segment)) return 'monthly';
  if (PRICE_YEARLY.test(segment)) return 'yearly';
  if (PRICE_OTHER_PERIOD.test(segment)) return 'other';
  return 'none';
}

function collectPriceConflicts(material) {
  const segments = material
    .split(/[，。；！？\n,;!?]+/)
    .map((part) => part.trim())
    .filter((part) => /(\d+(?:\.\d+)?)\s*元/.test(part));

  const groups = new Map();
  for (const segment of segments) {
    const position = pricePosition(segment);
    for (const match of segment.matchAll(/(\d+(?:\.\d+)?)\s*元/g)) {
      const prefix = segment.slice(Math.max(0, match.index - 10), match.index);
      if (PROMO_AMOUNT.test(prefix)) continue;
      if (!groups.has(position)) groups.set(position, []);
      groups.get(position).push({ price: match[1], segment });
    }
  }

  const conflicting = [...groups.values()].filter(
    (list) => unique(list.map((item) => item.price)).length > 1,
  );
  if (conflicting.length === 0) return null;

  const prices = unique(conflicting.flat().map((item) => item.price));
  const quotes = unique(conflicting.flat().map((item) => item.segment));
  const items = quotes.map((quote) => {
    const start = material.indexOf(quote);
    return { quote, start, end: start + quote.length };
  });
  return { prices, items };
}

/**
 * 复核单条陈述。返回 null 表示无问题；返回对象包含降级后的字段。
 */
export function auditStatement(statement, citationMap, material, conflicts) {
  const quotes = statement.citationIds
    .map((id) => citationMap.get(id))
    .filter(Boolean);
  const joined = quotes.map((item) => item.quote).join('\n');
  const reasons = [];
  const factType = statement.factType && FACT_TYPES[statement.factType]
    ? statement.factType
    : detectFactType(statement.claim);

  if (statement.level !== 'unknown') {
    const completion = COMPLETION.exec(statement.claim);
    if (completion && !COMPLETION.test(joined)) {
      reasons.push('确认稿没有写明该完成动作，完成动作缺少依据');
    }
    if (completion && NEGATED.test(joined)) {
      reasons.push('确认稿的语境是否定的（未/没有/尚未），不能读成已经完成');
    }
    if (NEGATED.test(statement.claim) && !NEGATED.test(joined) && COMPLETION.test(joined)) {
      reasons.push('确认稿写明已经完成，不能改写成未完成');
    }
    if (ACTOR_ACTION.test(statement.claim) && !COMPLETION.test(joined)) {
      reasons.push('确认稿只写了报名路径或价格，没有报名、付款或入账记录');
    }

    const ratio = RATIO.exec(statement.claim);
    if (ratio && !joined.includes(ratio[1])) {
      reasons.push('确认稿引文没有出现该比例，比例缺少依据');
    }
    for (const match of statement.claim.matchAll(MONEY)) {
      if (!joined.includes(match[1])) {
        reasons.push('确认稿引文没有出现该金额，金额缺少依据');
      }
    }

    const assertsFinalPrice = /(实际|最终|统一|就是|应为)/.test(statement.claim) && /元/.test(statement.claim);
    if (conflicts && assertsFinalPrice) {
      reasons.push(
        `确认稿同时出现 ${conflicts.prices.join(' 元、')} 元两种说法，不能断言唯一价格`,
      );
    }
  }

  if (reasons.length === 0) {
    return { ...statement, factType, audit: { status: 'ok', reasons: [] } };
  }

  const conservative = conservativeRestatement(statement, quotes, reasons);
  const keepConflict = conflicts && /元/.test(statement.claim) && /(实际|最终|统一|就是|应为)/.test(statement.claim);

  return {
    ...statement,
    level: 'unknown',
    claim: keepConflict ? '材料对同一套餐给出两种价格，最终价格未知' : conservative.claim,
    basis: `自动复核：${reasons.join('；')}`,
    gap: keepConflict
      ? `确认稿并列出现 ${conflicts.prices.join(' 元、')} 元，没有说明以哪个为准。`
      : conservative.gap,
    question: conservative.question,
    factType,
    audit: { status: 'adjusted', reasons },
    conflictQuotes: keepConflict ? conflicts.items : undefined,
  };
}

export function auditResult(result, material) {
  const citationMap = new Map(result.citations.map((item) => [item.id, item]));
  const conflicts = collectPriceConflicts(material);
  const stats = { adjusted: 0, ok: 0 };

  const sections = result.sections.map((section) => ({
    category: section.category,
    statements: section.statements.map((statement) => {
      const audited = auditStatement(statement, citationMap, material, conflicts);
      if (audited.audit?.status === 'adjusted') stats.adjusted += 1;
      else stats.ok += 1;
      return audited;
    }),
  }));

  return { ...result, sections, audit: stats };
}
