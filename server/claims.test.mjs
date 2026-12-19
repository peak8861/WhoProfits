// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { validateModelOutput } from './analysis.mjs';
import { auditResult } from './claims.mjs';

function section(category, statements) {
  return { category, statements };
}

function defaults() {
  return [
    section('参与者', [
      { level: '已证实', claim: '确认稿写有推广链接。', basis: '原文直接写出。', citationIds: ['E1'], gap: '' },
    ]),
    section('商业模式', [
      { level: '已证实', claim: '确认稿写有开通方式。', basis: '原文直接写出。', citationIds: ['E1'], gap: '' },
    ]),
    section('收入来源', [
      { level: '未知', claim: '收入来源未知。', basis: '确认稿没有说明。', citationIds: [], gap: '缺少收入与结算说明。' },
    ]),
    section('消费者成本', [
      { level: '未知', claim: '消费者成本未知。', basis: '确认稿没有报价。', citationIds: [], gap: '缺少价格说明。' },
    ]),
  ];
}

function run(material, { citations, sections } = {}) {
  const raw = {
    citations: citations ?? [{ id: 'E1', quote: material }],
    sections: sections ?? defaults(),
  };
  return auditResult(validateModelOutput(raw, material), material);
}

describe('高风险主张的服务端复核', () => {
  it('只有专属链接时，不能把“已经收取 20% 佣金”当作事实或比例推测', () => {
    const material = '通过小禾专属链接开通。';
    const result = run(material, {
      sections: [
        section('参与者', [
          {
            level: '已证实',
            claim: '小禾已经收取20%的佣金。',
            basis: '专属链接意味着分成。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        ...defaults().slice(1),
      ],
    });

    const statement = result.sections[0].statements[0];
    expect(statement.level).toBe('unknown');
    expect(statement.claim).toBe('佣金比例与实际到账情况未知');
    expect(statement.gap).toContain('没有佣金比例');
    expect(statement.question).toContain('结算单');
    expect(statement.audit.status).toBe('adjusted');
    expect(JSON.stringify(result)).not.toContain('20%');
    expect(result.audit.adjusted).toBeGreaterThan(0);
  });

  it('价格与报名路径可以证实，但不能推出已报名或已付款', () => {
    const material = '报名费1299元，通过阿澈专属链接报名。';
    const result = run(material, {
      sections: [
        section('消费者成本', [
          {
            level: '已证实',
            claim: '确认稿列出报名费1299元。',
            basis: '原文直接写出价格。',
            citationIds: ['E1'],
            gap: '',
            factType: 'price',
          },
          {
            level: '已证实',
            claim: '已有人通过链接报名并付款。',
            basis: '链接存在。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        ...defaults().slice(0, 3),
      ],
    });

    const [price, paid] = result.sections.find((item) => item.category === '消费者成本').statements;
    expect(price.level).toBe('confirmed');
    expect(price.factType).toBe('price');
    expect(price.claim).toContain('1299');
    expect(paid.level).toBe('unknown');
    expect(paid.claim).toContain('是否有人已经报名、付款或成交未知');
    expect(paid.question).toContain('报名记录');
  });

  it('退款承诺可证实，实际退款到账必须另证', () => {
    const material = '支持随时退款。';
    const result = run(material, {
      sections: [
        section('消费者成本', [
          {
            level: '已证实',
            claim: '页面承诺支持随时退款。',
            basis: '原文直接写出承诺。',
            citationIds: ['E1'],
            gap: '',
            factType: 'refund-promise',
          },
          {
            level: '已证实',
            claim: '已退款并到账。',
            basis: '页面写了退款。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        ...defaults().slice(0, 3),
      ],
    });

    const [promise, actual] = result.sections.find((item) => item.category === '消费者成本').statements;
    expect(promise.level).toBe('confirmed');
    expect(promise.factType).toBe('refund-promise');
    expect(actual.level).toBe('unknown');
    expect(actual.claim).toContain('实际退款是否发生、何时到账未知');
    expect(actual.gap).toContain('退款申请');
  });

  it('协议约定的比例可以说“材料写有约定”，但仍不能断言已到账', () => {
    const material = '推广协议约定按订单金额的10%结算。';
    const result = run(material, {
      sections: [
        section('收入来源', [
          {
            level: '已证实',
            claim: '材料写有按订单金额10%结算的约定。',
            basis: '原文直接写出约定。',
            citationIds: ['E1'],
            gap: '',
            factType: 'commission-agreement',
          },
          {
            level: '已证实',
            claim: '已按10%结算到账。',
            basis: '协议写了10%。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        defaults()[0],
        defaults()[1],
        defaults()[3],
      ],
    });

    const [agreement, settled] = result.sections.find((item) => item.category === '收入来源').statements;
    expect(agreement.level).toBe('confirmed');
    expect(agreement.factType).toBe('commission-agreement');
    expect(settled.level).toBe('unknown');
    expect(settled.claim).toBe('佣金比例与实际到账情况未知');
  });

  it('“未支付佣金”不能被读成“已支付”', () => {
    const material = '推广协议约定按10%结算，但目前未支付佣金。';

    const wrong = run(material, {
      sections: [
        section('收入来源', [
          {
            level: '已证实',
            claim: '已支付佣金。',
            basis: '出现了佣金字样。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        defaults()[0],
        defaults()[1],
        defaults()[3],
      ],
    });
    const wrongStatement = wrong.sections.find((item) => item.category === '收入来源').statements[0];
    expect(wrongStatement.level).toBe('unknown');
    expect(wrongStatement.claim).not.toContain('已支付佣金');
    expect(wrongStatement.audit.reasons.join('')).toContain('否定');

    const correct = run(material, {
      sections: [
        section('收入来源', [
          {
            level: '已证实',
            claim: '材料写明目前未支付佣金。',
            basis: '原文直接写出否定状态。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        defaults()[0],
        defaults()[1],
        defaults()[3],
      ],
    });
    expect(correct.sections.find((item) => item.category === '收入来源').statements[0].level).toBe(
      'confirmed',
    );
  });

  it('同一套餐出现两种价格时并列冲突原文，最终价格未知', () => {
    const material = '年卡续费价为29.90元，另一处写续费价为39.90元。';
    const result = run(material, {
      sections: [
        section('消费者成本', [
          {
            level: '已证实',
            claim: '实际续费价为29.90元。',
            basis: '材料写了价格。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        ...defaults().slice(0, 3),
      ],
    });

    const statement = result.sections.find((item) => item.category === '消费者成本').statements[0];
    expect(statement.level).toBe('unknown');
    expect(statement.claim).toContain('最终价格未知');
    expect(statement.conflictQuotes.length).toBeGreaterThanOrEqual(2);
    expect(statement.conflictQuotes.map((item) => item.quote).join('')).toContain('39.90');
  });

  it('首月价与次月续费价不同，不算同一套餐的价格冲突', () => {
    const material = '首月9.90元，次月起每月29.90元。';
    const result = run(material, {
      sections: [
        section('消费者成本', [
          {
            level: '已证实',
            claim: '实际每月续费29.90元。',
            basis: '原文直接写出续费价。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        ...defaults().slice(0, 3),
      ],
    });

    const statement = result.sections.find((item) => item.category === '消费者成本').statements[0];
    expect(statement.level).toBe('confirmed');
    expect(statement.claim).not.toContain('最终价格未知');
    expect(statement.audit.status).toBe('ok');
  });

  it('续费价与赠品金额不同，不算同一套餐的价格冲突', () => {
    const material = '首月9.90元，次月起每月29.90元，另赠价值100元的课程。';
    const result = run(material, {
      sections: [
        section('消费者成本', [
          {
            level: '已证实',
            claim: '实际每月续费29.90元。',
            basis: '原文直接写出续费价。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        ...defaults().slice(0, 3),
      ],
    });

    const statement = result.sections.find((item) => item.category === '消费者成本').statements[0];
    expect(statement.level).toBe('confirmed');
    expect(statement.conflictQuotes).toBeUndefined();
  });

  it('正常主张不会被一律降为未知', () => {
    const material = '柔光阅读器年卡，广告页写限时价 268 元，支持随时退款。';
    const result = run(material, {
      sections: [
        section('参与者', [
          {
            level: '已证实',
            claim: '确认稿写明产品为柔光阅读器年卡。',
            basis: '原文直接写出产品。',
            citationIds: ['E1'],
            gap: '',
          },
        ]),
        ...defaults().slice(1),
      ],
    });
    const statement = result.sections[0].statements[0];
    expect(statement.level).toBe('confirmed');
    expect(statement.audit.status).toBe('ok');
    expect(statement.factType).toBe('other');
  });
});

describe('引用位置定位', () => {
  const material = '基础版每月29.90元，升级版每月29.90元。';

  it('同一原文出现两次时，显式正确的第二处切片可以通过', () => {
    const quote = '每月29.90元';
    const second = material.lastIndexOf(quote);
    const validated = validateModelOutput(
      {
        citations: [{ id: 'E1', quote, start: second, end: second + quote.length }],
        sections: defaults(),
      },
      material,
    );
    expect(validated.citations[0].start).toBe(second);
    expect(validated.citations[0].ambiguous).toBe(false);
  });

  it('错误切片被拒绝', () => {
    expect(() =>
      validateModelOutput(
        {
          citations: [{ id: 'E1', quote: '每月29.90元', start: 0, end: 6 }],
          sections: defaults(),
        },
        material,
      ),
    ).toThrow(/切片长度与原文不一致|切片与原文不一致/);
  });

  it('未给位置且多处命中时标记为无法唯一定位并列出候选', () => {
    const validated = validateModelOutput(
      { citations: [{ id: 'E1', quote: '每月29.90元' }], sections: defaults() },
      material,
    );
    const [citation] = validated.citations;
    expect(citation.ambiguous).toBe(true);
    expect(citation.candidates.length).toBe(2);
    expect(citation.candidates[1].start).toBe(material.lastIndexOf('每月29.90元'));
  });
});
