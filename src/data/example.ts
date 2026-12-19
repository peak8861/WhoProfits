export type EvidenceLevel = 'confirmed' | 'signal' | 'unknown';

export const LEVEL_LABEL: Record<EvidenceLevel, string> = {
  confirmed: '已证实',
  signal: '有迹象',
  unknown: '未知',
};

export const LEVEL_ORDER: EvidenceLevel[] = ['confirmed', 'signal', 'unknown'];

export const EXAMPLE_MATERIAL =
  '星芽训练营，报名页标价 299 元。通过阿禾专属链接报名。配套工具免费试用 7 天，后续费用以工具页面为准。';

export type Statement = {
  id: string;
  level: EvidenceLevel;
  claim: string;
  /** 判断理由，展开后可见 */
  basis: string;
  /** 材料原文，必须是 EXAMPLE_MATERIAL 的连续片段；未知项没有可引用原文时为空 */
  quote?: string;
  /** 仅未知项填写：说明缺什么信息才能判断 */
  gap?: string;
};

export type ExampleCard = {
  id: string;
  category: string;
  /** 卡片结论（收入来源与消费者成本使用规定表述） */
  summary: string;
  statements: Statement[];
};

export const EXAMPLE_CARDS: ExampleCard[] = [
  {
    id: 'actors',
    category: '参与者',
    summary: '材料里出现两个主体：星芽训练营（报名收费方）与阿禾专属链接（来源标记）。',
    statements: [
      {
        id: 'actors-1',
        level: 'confirmed',
        claim: '星芽训练营是本次报名的收费主体。',
        basis: '价格由星芽训练营的报名页给出，报名动作与它直接相关。',
        quote: '星芽训练营，报名页标价 299 元。',
      },
      {
        id: 'actors-2',
        level: 'signal',
        claim: '“阿禾专属链接”可能对应一位推广者或代理，而不是普通报名入口。',
        basis: '链接被人名冠名，通常用于区分来源；但材料没有说明阿禾的身份。',
        quote: '通过阿禾专属链接报名。',
      },
      {
        id: 'actors-3',
        level: 'unknown',
        claim: '阿禾与星芽训练营的合作关系未知。',
        basis: '材料只出现“阿禾专属链接”，未说明阿禾是员工、代理、学员还是其他角色。',
        gap: '缺少：阿禾的身份说明、与训练营的合作形式或授权证据。',
      },
    ],
  },
  {
    id: 'model',
    category: '商业模式',
    summary: '以付费报名作为入口，并用工具试用承接报名之后的关系。',
    statements: [
      {
        id: 'model-1',
        level: 'confirmed',
        claim: '用户通过付费报名参加训练营。',
        basis: '报名页直接标价 299 元，属于报名环节的明示收费。',
        quote: '报名页标价 299 元。',
      },
      {
        id: 'model-2',
        level: 'confirmed',
        claim: '报名通过带有“阿禾”标记的专属链接完成。',
        basis: '材料原文写明通过阿禾专属链接报名，报名路径带有来源标记。',
        quote: '通过阿禾专属链接报名。',
      },
      {
        id: 'model-3',
        level: 'unknown',
        claim: '报名之后是否存在二次销售或升级套餐，未知。',
        basis: '材料只提到配套工具试用，没有说明是否推销其他付费项目。',
        gap: '缺少：报名后的服务清单、是否存在升级或续费产品。',
      },
    ],
  },
  {
    id: 'revenue',
    category: '收入来源',
    summary: '专属链接可能用于报名归因，是否分佣待核实',
    statements: [
      {
        id: 'revenue-1',
        level: 'signal',
        claim: '专属链接可能用于报名归因，是否分佣待核实。',
        basis: '带人名的专属链接常见用途是记录报名来源；材料没有出现分佣、返点或结算说明。',
        quote: '通过阿禾专属链接报名。',
      },
      {
        id: 'revenue-2',
        level: 'confirmed',
        claim: '报名页的 299 元是可直接观察到的收费。',
        basis: '报名页明示标价，金额和收费环节都能从材料中读到。',
        quote: '报名页标价 299 元。',
      },
      {
        id: 'revenue-3',
        level: 'unknown',
        claim: '工具试用结束后的费用归谁收取，未知。',
        basis: '材料只写“后续费用以工具页面为准”，没有说明工具的提供方与收款方。',
        gap: '缺少：工具服务条款、收费主体、结算页面。',
      },
    ],
  },
  {
    id: 'cost',
    category: '消费者成本',
    summary: '材料标价 299 元，试用后费用及是否续费未知',
    statements: [
      {
        id: 'cost-1',
        level: 'confirmed',
        claim: '报名环节的明示支出为 299 元。',
        basis: '报名页标价可被直接核对，这是材料中唯一确定的金额。',
        quote: '报名页标价 299 元。',
      },
      {
        id: 'cost-2',
        level: 'signal',
        claim: '免费试用 7 天结束后，可能出现新的工具费用。',
        basis: '材料用“后续费用以工具页面为准”提示了报名之外的潜在支出，但没有给出金额。',
        quote: '后续费用以工具页面为准。',
      },
      {
        id: 'cost-3',
        level: 'unknown',
        claim: '试用结束后的费用金额、以及是否自动续费，未知。',
        basis: '材料没有工具定价页，也没有续费与退款条款。',
        gap: '缺少：工具定价、续费规则、取消与退款方式。',
      },
    ],
  },
];
