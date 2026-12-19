import { useEffect, useRef, useState } from 'react';
import {
  AnalysisRequestError,
  requestAnalysis,
  type AnalysisFailure,
  type AnalysisResult,
  type Citation,
  type FactType,
} from '../lib/analysis';
import { LevelBadge } from './Statement';

type Phase = 'idle' | 'consent' | 'loading' | 'success' | 'error';

export type EvidenceRange = { start: number; end: number; id: string };

const FACT_LABELS: Record<FactType, string> = {
  price: '标价',
  payment: '实际付款',
  'commission-agreement': '分佣约定',
  'commission-settlement': '实际到账',
  'refund-promise': '退款承诺',
  'refund-actual': '实际退款',
  action: '报名/下单路径',
  other: '其他',
};

const FAILURE_HINTS: Record<string, string> = {
  'not-configured':
    '在服务端环境变量中配置 WHOPROFITS_LLM_API_KEY（可选 BASE_URL / MODEL），或只配置 DEEPSEEK_API_KEY 使用 DeepSeek，然后重启服务再点重试。',
  'rate-limit': '模型服务正在限流，稍等片刻再重试；这段时间材料仍保留在本页。',
  timeout: '模型响应超时。可以重试，或回到工作台继续补充材料。',
  'invalid-output': '模型输出没有通过原文引用校验，已整份拒绝展示，没有把无依据结论写入页面。',
  upstream: '上游模型服务异常，确认材料仍然保留，可以重试。',
  network: '无法连接本机分析服务，请确认已运行 node server/index.mjs。',
  'bad-request': '当前确认稿不符合分析接口要求，请回到工作台检查后重新确认。',
};

export function AnalysisPanel({
  materialText,
  sourceType,
  onHighlight,
}: {
  materialText: string;
  sourceType: 'text' | 'image';
  onHighlight?: (range: EvidenceRange | null) => void;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [failure, setFailure] = useState<AnalysisFailure | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [cancelNotice, setCancelNotice] = useState(false);

  const jobRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  // 确认稿一旦变化，旧结果、旧证据与在途请求全部作废
  useEffect(() => {
    jobRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase('idle');
    setResult(null);
    setFailure(null);
    setCancelNotice(false);
    onHighlight?.(null);
  }, [materialText]); // eslint-disable-line react-hooks/exhaustive-deps

  // 只显示真实的已等待秒数，不编造进度或预计完成时间
  useEffect(() => {
    if (phase !== 'loading') return;
    const startedAt = Date.now();
    setElapsed(0);
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(
    () => () => {
      jobRef.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  async function run() {
    if (phase === 'loading') return;
    const jobId = jobRef.current + 1;
    jobRef.current = jobId;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setPhase('loading');
    setFailure(null);
    setCancelNotice(false);
    onHighlight?.(null);

    try {
      const analysis = await requestAnalysis(materialText, {
        sourceType,
        signal: controller.signal,
      });
      if (jobRef.current !== jobId) return;
      setResult(analysis);
      setPhase('success');
    } catch (error) {
      if (jobRef.current !== jobId) return;
      if (error instanceof AnalysisRequestError && error.kind === 'cancelled') {
        setPhase('idle');
        return;
      }
      const kind = error instanceof AnalysisRequestError ? error.kind : 'upstream';
      const message = error instanceof Error ? error.message : '分析失败，请重试';
      setFailure({ kind, message });
      setPhase('error');
    }
  }

  function confirmConsent() {
    void run();
  }

  function cancelRunning() {
    jobRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setCancelNotice(true);
    setPhase(result ? 'success' : 'idle');
  }

  const citationMap = new Map<string, Citation>(
    (result?.citations ?? []).map((citation) => [citation.id, citation]),
  );

  const costSection = result?.sections.find((section) => section.category === '消费者成本');
  const headline =
    costSection?.statements.find((statement) => statement.level === 'confirmed') ??
    costSection?.statements[0];

  function renderCitation(citation: Citation) {
    if (citation.ambiguous) {
      return (
        <li key={citation.id} className="citation citation--ambiguous">
          <span className="citation__id">{citation.id}</span>
          <span className="citation__quote">原文：“{citation.quote}”</span>
          <span className="citation__range">该原文在确认稿中出现多次，无法唯一定位</span>
          <span className="citation__candidates">
            候选：
            {(citation.candidates ?? []).map((candidate) => (
              <button
                key={candidate.start}
                type="button"
                className="citation__locate"
                onClick={() =>
                  onHighlight?.({ start: candidate.start, end: candidate.end, id: citation.id })
                }
              >
                字符区间 {candidate.start}–{candidate.end}
              </button>
            ))}
          </span>
        </li>
      );
    }

    return (
      <li key={citation.id} className="citation">
        <span className="citation__id">{citation.id}</span>
        <span className="citation__quote">原文：“{citation.quote}”</span>
        <span className="citation__range">字符区间 {citation.start}–{citation.end}（0 起算，不含末端）</span>
        <button
          type="button"
          className="citation__locate"
          onClick={() => onHighlight?.({ start: citation.start, end: citation.end, id: citation.id })}
        >
          在确认稿中定位
        </button>
      </li>
    );
  }

  return (
    <section className="panel analysis-panel" aria-labelledby="analysis-title">
      <div className="analysis-panel__head">
        <div>
          <p className="eyebrow">利益链分析</p>
          <h2 id="analysis-title" className="panel__title" tabIndex={-1}>
            四类结论
          </h2>
        </div>
        <span className="badge badge--pending">
          {result ? '引用已校验' : phase === 'loading' ? '分析中' : '待运行'}
        </span>
      </div>

      <p className="analysis-panel__intro">
        只使用当前确认稿。点“开始分析”并确认后，确认稿文字会经本机同源服务端转交给服务端配置的模型服务；
        截图与图片不会发送。前两级结论必须能在确认稿中回查原文，未知项会说明缺口。
      </p>
      <p className="analysis-legend">
        <strong>已证实</strong>仅表示确认稿直接写明；<strong>有迹象</strong>
        表示只有间接线索，可能存在其他解释；<strong>引用已定位</strong>
        仅表示原文可在确认稿中回查。三者都不代表事实已由第三方核实。
      </p>

      {phase === 'idle' ? (
        <>
          {cancelNotice ? (
            <p className="analysis-cancelled" role="status" data-testid="analysis-cancelled">
              已停止等待。材料仍然保留；模型服务是否已经计费，本页无法确认。
            </p>
          ) : null}
          <div className="analysis-panel__actions">
            <button type="button" className="btn btn--primary" onClick={() => setPhase('consent')}>
              开始分析
            </button>
            <span className="hint">不会自动发送，需要你主动确认。</span>
          </div>
        </>
      ) : null}

      {phase === 'consent' ? (
        <div className="consent" role="group" aria-labelledby="consent-title">
          <h3 id="consent-title" className="consent__title">
            首次分析前请确认
          </h3>
          <ul className="consent__list">
            <li>
              发送范围：当前确认稿的全部文字（{materialText.length} 字符）
              {materialText.length > 0
                ? `，开头为“${materialText.slice(0, 40)}${materialText.length > 40 ? '…' : ''}”`
                : ''}
              。
            </li>
            <li>
              不会发送：
              {sourceType === 'image'
                ? '截图图片、文件与草稿，仅发送校对或补录后的确认文字。'
                : '截图、文件或其他草稿。'}
            </li>
            <li>
              接收方：本机同源服务端 `/api/analyze`，再由服务端转交给已配置的模型服务（例如 DeepSeek）。
            </li>
            <li>需要调整：先取消，回到上方修改材料或补充条款；本页不会自动发送。</li>
            <li>建议发送前隐去姓名、电话、住址等个人信息。</li>
            <li>模型可能出错；引用会逐条校验，未通过校验的结果整份拒绝展示。</li>
          </ul>
          <div className="consent__actions">
            <button type="button" className="btn btn--primary" onClick={confirmConsent}>
              确认并发送
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setPhase('idle');
                const target = document.getElementById('material-title');
                target?.scrollIntoView?.({ block: 'start' });
                target?.focus?.();
              }}
            >
              先去修改
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setPhase('idle')}>
              取消
            </button>
          </div>
        </div>
      ) : null}

      {phase === 'loading' ? (
        <div className="analysis-status" role="status" aria-live="polite" aria-busy="true">
          <span className="analysis-status__lens" aria-hidden="true" />
          <span className="analysis-status__text">
            正在分析并校验引用… 已等待{' '}
            <strong data-testid="analysis-elapsed">{elapsed}</strong> 秒
          </span>
          <div className="analysis-status__actions">
            <a className="btn btn--small btn--ghost" href="#material-title">
              查看确认稿
            </a>
            <button type="button" className="btn btn--small btn--ghost" onClick={cancelRunning}>
              取消分析
            </button>
          </div>
        </div>
      ) : null}

      {phase === 'error' && failure ? (
        <div className="analysis-error" role="alert" data-testid="analysis-error">
          <p className="analysis-error__message">{failure.message}</p>
          {FAILURE_HINTS[failure.kind] ? (
            <p className="analysis-error__hint">{FAILURE_HINTS[failure.kind]}</p>
          ) : null}
          <button type="button" className="btn btn--small btn--ghost" onClick={() => void run()}>
            重试
          </button>
        </div>
      ) : null}

      {phase === 'success' && result ? (
        <>
          {headline ? (
            <div className="analysis-headline" data-testid="analysis-headline">
              <LevelBadge level={headline.level} />
              <p className="analysis-headline__claim">{headline.claim}</p>
              <p className="hint">
                这里只摘一条最直接涉及支出的结论；完整四类结论与引用在下面。
              </p>
            </div>
          ) : null}

          <details className="analysis-meta-details">
            <summary>技术信息（模型、用时与引用数）</summary>
            <div className="analysis-meta">
              <span>
                模型：{result.meta.provider} · {result.meta.model}
              </span>
              <span>用时 {(result.meta.durationMs / 1000).toFixed(1)} 秒</span>
              <span>引用 {result.citations.length} 条</span>
              {result.audit && result.audit.adjusted > 0 ? (
                <span data-testid="audit-adjusted">自动复核调整 {result.audit.adjusted} 条</span>
              ) : null}
              <span>仅基于确认稿</span>
            </div>
          </details>

          <div className="card-grid">
            {result.sections.map((section, index) => (
              <article
                className="analysis-card"
                key={section.category}
                style={{ animationDelay: `${index * 60}ms` }}
              >
                <h3 className="analysis-card__title">{section.category}</h3>
                <ul className="statement-list">
                  {section.statements.map((statement) => (
                    <li key={statement.id}>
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
                          {statement.factType ? (
                            <p className="statement__fact">
                              事实类型：{FACT_LABELS[statement.factType] ?? '其他'}
                              {statement.audit?.status === 'adjusted' ? (
                                <span className="statement__adjusted"> · 已按保守表述调整</span>
                              ) : null}
                            </p>
                          ) : null}
                          <p className="statement__basis">判断依据：{statement.basis}</p>
                          {statement.citationIds.length > 0 ? (
                            <ul className="citation-list">
                              {statement.citationIds.map((id) => {
                                const citation = citationMap.get(id);
                                return citation ? renderCitation(citation) : null;
                              })}
                            </ul>
                          ) : null}
                          {statement.conflictQuotes?.length ? (
                            <div className="statement__conflict">
                              <p className="statement__conflict-title">材料中的冲突原文：</p>
                              <ul className="citation-list">
                                {statement.conflictQuotes.map((item) => (
                                  <li key={item.start} className="citation">
                                    <span className="citation__quote">原文：“{item.quote}”</span>
                                    <span className="citation__range">
                                      字符区间 {item.start}–{item.end}（0 起算，不含末端）
                                    </span>
                                    <button
                                      type="button"
                                      className="citation__locate"
                                      onClick={() =>
                                        onHighlight?.({
                                          start: item.start,
                                          end: item.end,
                                          id: `${statement.id}-conflict`,
                                        })
                                      }
                                    >
                                      在确认稿中定位
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                          {statement.gap ? (
                            <p className="statement__gap">信息缺口：{statement.gap}</p>
                          ) : null}
                          {statement.question ? (
                            <p className="statement__question">建议查证：{statement.question}</p>
                          ) : null}
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>

          <div className="analysis-panel__actions">
            <button type="button" className="btn btn--small btn--ghost" onClick={() => void run()}>
              重新分析
            </button>
            <span className="hint">重新分析会再次发送同一份确认稿。</span>
          </div>
        </>
      ) : null}
    </section>
  );
}
