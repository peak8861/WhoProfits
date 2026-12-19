import { describe, expect, it } from 'vitest';
import { EXAMPLE_CARDS, EXAMPLE_MATERIAL, LEVEL_LABEL, LEVEL_ORDER } from './example';

describe('人工示例数据', () => {
  it('包含四类卡片', () => {
    expect(EXAMPLE_CARDS.map((card) => card.category)).toEqual([
      '参与者',
      '商业模式',
      '收入来源',
      '消费者成本',
    ]);
  });

  it('三个证据等级都出现在示例中', () => {
    const levels = new Set(
      EXAMPLE_CARDS.flatMap((card) => card.statements.map((statement) => statement.level)),
    );
    expect([...levels].sort()).toEqual([...LEVEL_ORDER].sort());
    expect(LEVEL_LABEL.confirmed).toBe('已证实');
    expect(LEVEL_LABEL.signal).toBe('有迹象');
    expect(LEVEL_LABEL.unknown).toBe('未知');
  });

  it('所有原文引用都是示例材料的连续片段', () => {
    for (const card of EXAMPLE_CARDS) {
      for (const statement of card.statements) {
        if (statement.quote) {
          expect(EXAMPLE_MATERIAL).toContain(statement.quote);
        }
      }
    }
  });

  it('每个未知项都说明了信息缺口', () => {
    for (const card of EXAMPLE_CARDS) {
      for (const statement of card.statements) {
        if (statement.level === 'unknown') {
          expect(statement.gap?.trim().length ?? 0).toBeGreaterThan(0);
        }
      }
    }
  });

  it('收入来源与消费者成本使用规定表述', () => {
    const revenue = EXAMPLE_CARDS.find((card) => card.category === '收入来源');
    const cost = EXAMPLE_CARDS.find((card) => card.category === '消费者成本');
    expect(revenue?.summary).toBe('专属链接可能用于报名归因，是否分佣待核实');
    expect(cost?.summary).toBe('材料标价 299 元，试用后费用及是否续费未知');
  });

  it('示例材料包含三句原始材料', () => {
    expect(EXAMPLE_MATERIAL).toBe(
      '星芽训练营，报名页标价 299 元。通过阿禾专属链接报名。配套工具免费试用 7 天，后续费用以工具页面为准。',
    );
  });
});
