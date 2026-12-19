import { useId, useState, type CSSProperties } from 'react';
import { useReducedMotion } from './useReducedMotion';

type DemoNode = {
  id: string;
  label: string;
  glyph: string;
  x: number;
  y: number;
  tone: string;
  note: string;
};

type DemoFlow = {
  id: string;
  from: string;
  to: string;
  label: string;
  path: string;
  width: number;
  color: string;
  dotColor: string;
};

/** 首页演示数据：全部虚构，与用户实际分析结果完全隔离 */
const NODES: DemoNode[] = [
  { id: 'consumer', label: '消费者', glyph: '消', x: 62, y: 84, tone: '#4F8EF7', note: '演示：按月付费' },
  { id: 'merchant', label: '商家', glyph: '商', x: 318, y: 62, tone: '#145A46', note: '演示：收款方' },
  { id: 'platform', label: '平台', glyph: '台', x: 318, y: 214, tone: '#10B981', note: '演示：技术服务' },
  { id: 'promoter', label: '推广者', glyph: '推', x: 62, y: 240, tone: '#F5B942', note: '演示：推广奖励' },
];

const FLOWS: DemoFlow[] = [
  {
    id: 'consumer-merchant',
    from: 'consumer',
    to: 'merchant',
    label: '订阅费 ¥29.90/月',
    path: 'M 86 92 C 150 108, 218 66, 292 66',
    width: 7,
    color: '#10B981',
    dotColor: '#6EE7B7',
  },
  {
    id: 'merchant-platform',
    from: 'merchant',
    to: 'platform',
    label: '技术服务费 ¥4.50/月',
    path: 'M 318 88 C 318 120, 318 156, 318 188',
    width: 4,
    color: '#4F8EF7',
    dotColor: '#A9C6FF',
  },
  {
    id: 'merchant-promoter',
    from: 'merchant',
    to: 'promoter',
    label: '推广奖励 ¥3.00/月',
    path: 'M 292 70 C 210 118, 150 246, 88 246',
    width: 3,
    color: '#F5B942',
    dotColor: '#FBE0A6',
  },
];

/** 首页动态资金关系示意：原生 SVG，悬停或键盘聚焦可高亮相关路径 */
export function MoneyFlowChart() {
  const reduced = useReducedMotion();
  const gradientPrefix = useId().replace(/:/g, '');
  const [active, setActive] = useState<string | null>(null);

  const relatedFlows = active
    ? new Set(FLOWS.filter((flow) => flow.from === active || flow.to === active).map((flow) => flow.id))
    : null;
  const relatedNodes = active
    ? new Set(
        FLOWS.filter((flow) => flow.from === active || flow.to === active).flatMap((flow) => [
          flow.from,
          flow.to,
        ]),
      )
    : null;

  return (
    <figure className="money-flow" data-testid="home-money-flow">
      <div className="money-flow__stage">
        <svg
          viewBox="0 0 380 310"
          className="money-flow__svg"
          role="group"
          aria-label="虚构演示：消费者、商家、平台与推广者之间的资金关系"
        >
          <defs>
            {FLOWS.map((flow) => (
              <linearGradient key={flow.id} id={`${gradientPrefix}-${flow.id}`} x1="0" x2="1">
                <stop offset="0%" stopColor={flow.color} stopOpacity="0.95" />
                <stop offset="100%" stopColor={flow.dotColor} stopOpacity="0.75" />
              </linearGradient>
            ))}
            <radialGradient id={`${gradientPrefix}-halo`}>
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
            </radialGradient>
          </defs>

          <circle cx={190} cy={150} r={132} fill={`url(#${gradientPrefix}-halo)`} />

          {FLOWS.map((flow, index) => {
            const dimmed = relatedFlows !== null && !relatedFlows.has(flow.id);
            return (
              <g
                key={flow.id}
                className={`flow-path${dimmed ? ' is-dimmed' : ''}${reduced ? ' is-static' : ''}`}
                style={{ '--flow-delay': `${0.25 + index * 0.18}s` } as CSSProperties}
              >
                <path
                  d={flow.path}
                  fill="none"
                  stroke={`url(#${gradientPrefix}-${flow.id})`}
                  strokeWidth={flow.width}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray={1}
                  strokeDashoffset={reduced ? 0 : 1}
                />
                {!reduced ? (
                  <circle r={3} fill={flow.dotColor} className="flow-dot">
                    <animateMotion
                      dur="4.2s"
                      repeatCount="indefinite"
                      begin={`${0.8 + index * 0.5}s`}
                      path={flow.path}
                    />
                  </circle>
                ) : null}
              </g>
            );
          })}

          {NODES.map((node, index) => {
            const dimmed =
              (relatedNodes !== null && !relatedNodes.has(node.id)) || false;
            const isActive = active === node.id;
            return (
              <g
                key={node.id}
                className={`flow-node${isActive ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}${reduced ? ' is-static' : ''}`}
                style={{ '--node-delay': `${0.05 + index * 0.12}s` } as CSSProperties}
                transform={`translate(${node.x} ${node.y})`}
                tabIndex={0}
                role="button"
                aria-pressed={isActive}
                aria-label={`${node.label}（虚构演示）。${node.note}`}
                onMouseEnter={() => setActive(node.id)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(node.id)}
                onBlur={() => setActive(null)}
                onClick={() => setActive((current) => (current === node.id ? null : node.id))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setActive((current) => (current === node.id ? null : node.id));
                  }
                }}
              >
                <circle r={30} fill={node.tone} opacity={0.1} />
                <circle r={22} fill="#fff" stroke={node.tone} strokeWidth={2} />
                <text textAnchor="middle" y={7} className="flow-node__glyph" fill={node.tone}>
                  {node.glyph}
                </text>
                <text textAnchor="middle" y={48} className="flow-node__label">
                  {node.label}
                </text>
              </g>
            );
          })}

          <text x={188} y={30} textAnchor="middle" className="flow-amount">
            ¥29.90 订阅费 · 演示
          </text>
          <text x={262} y={150} textAnchor="middle" className="flow-amount">
            ¥4.50
          </text>
          <text x={168} y={196} textAnchor="middle" className="flow-amount">
            ¥3.00
          </text>
        </svg>
        <span className="money-flow__badge">虚构演示 · 与你的分析无关</span>
      </div>
      <figcaption className="money-flow__caption">
        左图只演示消费者、商家、平台与推广者之间的资金方向，金额是虚构样例；你的材料里没有写明的分佣、抽成和利润，
        报告页不会画成资金流。
      </figcaption>
    </figure>
  );
}
