import { EXAMPLE_CARDS, EXAMPLE_MATERIAL } from '../data/example';
import { StatementItem } from './Statement';

export function ExampleWalkthrough() {
  return (
    <div className="example" data-testid="example-walkthrough">
      <div className="example__banner" role="note">
        <strong>虚构案例 · 人工示例</strong>
        <span>
          下面的案例由人工编写，用来展示四类卡片和三个证据等级。它不会读取、分析或影响你提交的材料。
        </span>
      </div>

      <header className="page-head">
        <p className="eyebrow">人工示例</p>
        <h1>星芽训练营的报名材料</h1>
        <p className="lead">
          一份只有三句话的宣传材料，也能拆出哪些事实可以确认、哪些只是迹象、哪些仍然未知。
        </p>
      </header>

      <section className="panel" aria-labelledby="example-source">
        <h2 id="example-source" className="panel__title">
          示例原文
        </h2>
        <blockquote className="source-quote" data-testid="example-source">
          {EXAMPLE_MATERIAL}
        </blockquote>
        <p className="hint">
          四类卡片中的所有“原文”引用都来自这段材料，未做改写。
        </p>
      </section>

      <div className="card-grid">
        {EXAMPLE_CARDS.map((card) => (
          <article className="analysis-card" key={card.id} aria-labelledby={`card-${card.id}`}>
            <h2 id={`card-${card.id}`} className="analysis-card__title">
              {card.category}
            </h2>
            <p className="analysis-card__summary">{card.summary}</p>
            <ul className="statement-list">
              {card.statements.map((statement) => (
                <li key={statement.id}>
                  <StatementItem statement={statement} />
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      <p className="hint example__footnote">
        示例到此为止：内容为静态人工编写，不来自 OCR、模型或你的材料，也不包含任何根据用户材料生成的结论。
      </p>
    </div>
  );
}
