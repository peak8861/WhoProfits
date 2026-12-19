import { LEVEL_LABEL, type EvidenceLevel, type Statement } from '../data/example';

export function LevelBadge({ level }: { level: EvidenceLevel }) {
  return (
    <span className={`badge badge--${level}`} data-level={level}>
      {LEVEL_LABEL[level]}
    </span>
  );
}

export function StatementItem({ statement }: { statement: Statement }) {
  return (
    <details className="statement">
      <summary className="statement__summary">
        <LevelBadge level={statement.level} />
        <span className="statement__claim">{statement.claim}</span>
        <span className="statement__toggle" aria-hidden="true">
          <span className="statement__toggle-closed">展开依据</span>
          <span className="statement__toggle-open">收起依据</span>
        </span>
      </summary>
      <div className="statement__body">
        <p className="statement__basis">判断依据：{statement.basis}</p>
        {statement.quote ? (
          <blockquote className="statement__quote">原文：“{statement.quote}”</blockquote>
        ) : null}
        {statement.gap ? <p className="statement__gap">信息缺口：{statement.gap}</p> : null}
      </div>
    </details>
  );
}
