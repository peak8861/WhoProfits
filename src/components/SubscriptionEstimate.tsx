import { useMemo, useState } from 'react';
import {
  analyzeSubscription,
  buildFormula,
  buildQuestions,
  buildRelationRows,
  computeTotalCents,
  ESTIMATE_MONTHS,
  formatCents,
  RELATION_LABEL,
  toCents,
  type Span,
} from '../lib/subscription';
import { buildCostBreakdown, buildTrendData } from '../lib/chartData';
import { AnimatedAmount } from './charts/AnimatedAmount';
import { CostDonutChart } from './charts/CostDonutChart';
import { CostTrendChart } from './charts/CostTrendChart';

export type EstimateRange = { start: number; end: number; id: string };

type Props = {
  materialText: string;
  assumption?: string | null;
  onHighlight?: (range: EstimateRange | null) => void;
};

/**
 * 本地订阅试算：完全不调用模型，也不发起网络请求。
 * 只把确认稿里写明的首月价与续费价做整数分相加；缺少条款时明确说“算不出”。
 * 图表只消费 chartData 的结果，不在这里重复实现费用计算。
 */
export function SubscriptionEstimate({ materialText, assumption = null, onHighlight }: Props) {
  const assumptionCents = useMemo(
    () => (assumption ? toCents(assumption) : null),
    [assumption],
  );
  const analysis = useMemo(
    () => analyzeSubscription(materialText, assumptionCents),
    [materialText, assumptionCents],
  );
  const questions = useMemo(() => buildQuestions(analysis, materialText), [analysis, materialText]);
  const relations = useMemo(
    () => buildRelationRows(materialText, analysis),
    [materialText, analysis],
  );
  const [months, setMonths] = useState(12);
  const [copyState, setCopyState] = useState<{ id: string; ok: boolean } | null>(null);

  const breakdown = useMemo(() => buildCostBreakdown(analysis, months), [analysis, months]);
  const trend = useMemo(() => buildTrendData(analysis, months), [analysis, months]);

  function locate(span: Span | null | undefined, id: string) {
    if (!span || !onHighlight) return null;
    return (
      <button
        type="button"
        className="citation__locate"
        onClick={() => onHighlight({ start: span.start, end: span.end, id })}
      >
        定位原文
      </button>
    );
  }

  async function copyQuestion(id: string, text: string) {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(text);
      setCopyState({ id, ok: true });
    } catch {
      setCopyState({ id, ok: false });
    }
  }

  if (analysis.status === 'not-applicable') {
    return null;
  }

  const badge =
    analysis.status === 'ready'
      ? '按条款试算'
      : analysis.status === 'insufficient'
        ? '本地试算'
        : '暂不支持';

  const firstMonthCents =
    analysis.status === 'ready' || analysis.status === 'insufficient'
      ? (analysis.firstMonth?.cents ?? null)
      : null;
  const firstSpan =
    analysis.status === 'ready' || analysis.status === 'insufficient'
      ? (analysis.firstMonth?.span ?? null)
      : null;
  const monthlySpan = analysis.status === 'ready' ? analysis.monthly.span : null;
  const blockedReasons = analysis.status === 'ready' ? [] : analysis.reasons;
  const totalCents =
    analysis.status === 'ready' ? computeTotalCents(analysis, months).total : null;
  const remainingCents =
    analysis.status === 'ready' ? computeTotalCents(analysis, months).remaining : null;
  const unknownRows = relations.filter((row) => row.kind === 'unknown');
  const pendingCount =
    analysis.status === 'ready'
      ? unknownRows.length +
        (analysis.monthly.source === 'assumption' ? 1 : 0) +
        questions.length
      : analysis.reasons.length + unknownRows.length;

  return (
    <section className="panel estimate-panel" aria-labelledby="estimate-title" data-testid="estimate-panel">
      <div className="estimate-panel__head">
        <div>
          <p className="eyebrow">本地试算</p>
          <h2 id="estimate-title" className="panel__title" tabIndex={-1}>
            这笔钱先算清楚
          </h2>
        </div>
        <span className="badge badge--pending" data-testid="estimate-badge">
          {badge}
        </span>
      </div>
      <p className="estimate-panel__intro">
        只用确认稿里写明的条款做整数运算，不调用模型、不发起请求；没写明的价格会直接说“算不出”，不替你补全。
      </p>

      <div className="kpi-grid" data-testid="kpi-grid">
        <article className="kpi-card kpi-card--total">
          <span className="kpi-card__label">预计总支出</span>
          <strong
            className={`kpi-card__value${totalCents === null ? ' kpi-card__value--muted' : ''}`}
            data-testid="kpi-total"
          >
            {totalCents === null ? (
              '暂无法确定'
            ) : (
              <AnimatedAmount cents={totalCents} />
            )}
          </strong>
          <span className="kpi-card__meta">
            {totalCents === null ? '缺少条件时不按 0 元计' : `按 ${months} 个月计 · 整数分相加`}
          </span>
        </article>

        <article className="kpi-card">
          <span className="kpi-card__label">首月费用</span>
          <strong
            className={`kpi-card__value${firstMonthCents === null ? ' kpi-card__value--muted' : ''}`}
            data-testid="estimate-first-month"
          >
            {firstMonthCents === null ? (
              '未写明'
            ) : analysis.status === 'insufficient' ? (
              `首月标价 ${formatCents(firstMonthCents)} 元`
            ) : (
              <>
                {formatCents(firstMonthCents)} 元
                {locate(firstSpan, 'estimate-first-month')}
              </>
            )}
          </strong>
          <span className="kpi-card__meta">第 1 个月按条款应付</span>
        </article>

        <article className="kpi-card">
          <span className="kpi-card__label">后续费用</span>
          <strong
            className={`kpi-card__value${remainingCents === null ? ' kpi-card__value--muted' : ''}`}
            data-testid="kpi-remaining"
          >
            {remainingCents === null ? (
              analysis.status === 'insufficient' ? '续费价未知' : '暂不估算'
            ) : (
              <AnimatedAmount cents={remainingCents} />
            )}
          </strong>
          <span className="kpi-card__meta">
            {analysis.status === 'ready' ? (
              <>
                次月起每月{' '}
                <span data-testid="estimate-monthly">{formatCents(analysis.monthly.cents)} 元</span>
                {analysis.monthly.source === 'assumption' ? (
                  <span className="badge badge--pending" data-testid="estimate-assumption">
                    用户假设
                  </span>
                ) : null}
                {locate(monthlySpan, 'estimate-monthly')}
              </>
            ) : (
              '未写明的续费价不进入合计'
            )}
          </span>
        </article>

        <article className="kpi-card kpi-card--pending">
          <span className="kpi-card__label">待核实项目</span>
          <strong className="kpi-card__value" data-testid="kpi-pending">
            {pendingCount} 项
          </strong>
          <span className="kpi-card__meta">
            {analysis.status === 'ready'
              ? '未知关系、假设价与待追问问题'
              : '缺少的条件与未知关系'}
          </span>
        </article>
      </div>

      {analysis.status === 'ready' && breakdown.status === 'ready' ? (
        <div className="cost-visual-grid">
          <section className="chart-card chart-card--donut" aria-labelledby="donut-title">
            <div className="chart-card__head">
              <h3 id="donut-title" className="chart-card__title">
                消费构成
              </h3>
              <span className="chart-card__hint">按 {months} 个月计</span>
            </div>
            <CostDonutChart
              breakdown={breakdown}
              onLocate={(span, id) => onHighlight?.({ start: span.start, end: span.end, id })}
            />
          </section>

          <section className="chart-card chart-card--unknowns" aria-labelledby="unknown-title">
            <div className="chart-card__head">
              <h3 id="unknown-title" className="chart-card__title">
                没有算进比例的费用
              </h3>
              <span className="badge badge--signal">不计入 0 元</span>
            </div>
            <ul className="unknown-list">
              {unknownRows.slice(0, 4).map((row) => (
                <li key={row.id}>
                  <strong>{row.label}</strong>
                  <p>{row.note}</p>
                </li>
              ))}
              {analysis.monthly.source === 'assumption' ? (
                <li>
                  <strong>续费价是用户假设</strong>
                  <p>比例按你填写的假设价计算，不是材料条款，也不随分析发送给模型。</p>
                </li>
              ) : null}
              <li>
                <strong>优惠券、押金、手续费与未写明的调价</strong>
                <p>材料没有给出具体计费语义，图表不把它们算进比例。</p>
              </li>
            </ul>
            <p className="chart-note">
              只有可确定且不重复的费用才参与比例；金额未知的项目保持未知，不虚构宽度或占比。
            </p>
          </section>
        </div>
      ) : (
        <section className="cost-blocked" data-testid="cost-blocked" aria-labelledby="blocked-title">
          <h3 id="blocked-title" className="chart-card__title">
            费用构成暂不生成环形图
          </h3>
          <ul className="estimate-missing">
            {blockedReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <p className="chart-note">
            只显示已经确定的首月费用；续费价未知或存在冲突时不画趋势，也不虚构比例和金额。
          </p>
        </section>
      )}

      {analysis.status === 'ready' && trend ? (
        <section className="chart-card chart-card--trend" aria-labelledby="trend-title">
          <div className="chart-card__head">
            <h3 id="trend-title" className="chart-card__title">
              未来支出趋势
            </h3>
            <span className="chart-card__hint">累计预计支出</span>
          </div>
          <CostTrendChart
            trend={trend}
            onMonthsChange={setMonths}
            onLocate={
              analysis.monthly.span
                ? () =>
                    onHighlight?.({
                      start: analysis.monthly.span!.start,
                      end: analysis.monthly.span!.end,
                      id: 'trend-monthly',
                    })
                : undefined
            }
          />
        </section>
      ) : null}

      {analysis.status === 'ready' ? (
        <>
          <div className="estimate-options" role="group" aria-label="选择试算月数">
            {ESTIMATE_MONTHS.map((option) => {
              const { total } = computeTotalCents(analysis, option);
              return (
                <button
                  key={option}
                  type="button"
                  className={`estimate-option${months === option ? ' estimate-option--active' : ''}`}
                  aria-pressed={months === option}
                  onClick={() => setMonths(option)}
                  data-testid={`estimate-option-${option}`}
                >
                  <span className="estimate-option__label">{option} 个月</span>
                  <strong className="estimate-option__amount" data-testid={`estimate-total-${option}`}>
                    {formatCents(total)} 元
                  </strong>
                </button>
              );
            })}
          </div>

          <p className="estimate-formula" data-testid="estimate-formula">
            {buildFormula(analysis, months)}
          </p>
          {months > 1 ? (
            <p className="hint" data-testid="estimate-remaining">
              后 {computeTotalCents(analysis, months).remainingMonths} 个月合计{' '}
              {formatCents(computeTotalCents(analysis, months).remaining)} 元
            </p>
          ) : null}
          <p className="hint estimate-note">
            按条款试算：只表示按确认稿现价连续订阅所选月数的合计，不代表已经扣款，也不含优惠券、手续费或未写明的调价；不把月费乘 12 当作商家承诺的年费。
          </p>
          {analysis.monthly.source === 'assumption' ? (
            <p className="hint" data-testid="assumption-note">
              试算使用你填写的假设价（用户假设），它不是材料条款，也不会随分析发送给模型。
            </p>
          ) : assumptionCents !== null ? (
            <p className="hint">补充条款里已有续费价，假设价未参与本次试算。</p>
          ) : null}
        </>
      ) : null}

      {analysis.status === 'insufficient' ? (
        <>
          <p className="estimate-unavailable" data-testid="estimate-unavailable">
            连续订阅一年的费用暂时算不出
          </p>
          <ul className="estimate-missing" data-testid="estimate-missing">
            {analysis.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <p className="hint">缺少的价格不会被猜成 0 元，也不会按首月价顶替续费价。</p>
        </>
      ) : null}

      {analysis.status === 'unsupported' ? (
        <div className="estimate-unsupported" data-testid="estimate-unsupported">
          <p className="estimate-unavailable">这部分暂不做本地试算</p>
          <ul className="estimate-missing">
            {analysis.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <p className="hint">
            本地规则只处理单一按月订阅；遇到多套餐、价格冲突或非自然月周期时只说明原因，不会硬拼全年。
          </p>
        </div>
      ) : null}

      <section className="relation-block" aria-labelledby="relation-title">
        <h3 id="relation-title" className="relation-block__title">
          关系与未知项
        </h3>
        <ul className="relation-list">
          {relations.map((row) => (
            <li key={row.id} className={`relation relation--${row.kind}`} data-testid="relation-row">
              <span className="badge relation__badge">{RELATION_LABEL[row.kind]}</span>
              <div className="relation__body">
                <p className="relation__label">{row.label}</p>
                <p className="relation__value">{row.value}</p>
                <p className="relation__note">{row.note}</p>
                {locate(row.span, `relation-${row.id}`)}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {questions.length > 0 ? (
        <section className="estimate-questions" aria-labelledby="questions-title" data-testid="estimate-questions">
          <h3 id="questions-title" className="relation-block__title">
            还需要问清
          </h3>
          <ol className="question-list">
            {questions.map((question, index) => (
              <li key={question} className="question">
                <span className="question__text">{question}</span>
                <button
                  type="button"
                  className="btn btn--small btn--ghost"
                  onClick={() => void copyQuestion(`q-${index}`, question)}
                >
                  {copyState?.id === `q-${index}` && copyState.ok ? (
                    <svg
                      className="btn__icon"
                      viewBox="0 0 16 16"
                      width="14"
                      height="14"
                      aria-hidden="true"
                    >
                      <path
                        d="M3 8.5 6.5 12 13 4.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : (
                    <svg
                      className="btn__icon"
                      viewBox="0 0 16 16"
                      width="14"
                      height="14"
                      aria-hidden="true"
                    >
                      <rect x="5" y="5" width="8" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                      <path d="M3 11V3.5A1.5 1.5 0 0 1 4.5 2H10" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    </svg>
                  )}
                  复制问题
                </button>
              </li>
            ))}
          </ol>
          {copyState ? (
            <p className="hint" role="status" data-testid="copy-status">
              {copyState.ok ? '已复制。' : '复制失败，请手动选择上面的问题文字。'}
            </p>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}
