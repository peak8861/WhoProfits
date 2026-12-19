import { useEffect, useState } from 'react';
import { ExampleWalkthrough } from '../components/ExampleWalkthrough';
import { AnalysisPanel } from '../components/AnalysisPanel';
import { SupplementForm } from '../components/SupplementForm';
import { SubscriptionEstimate } from '../components/SubscriptionEstimate';
import { Link, useRouter } from '../router';
import { useCase } from '../state/CaseContext';
import { formatBytes } from '../lib/image';

type Highlight = { start: number; end: number };

function HighlightedText({
  text,
  offset,
  evidence,
  testId,
}: {
  text: string;
  offset: number;
  evidence: Highlight | null;
  testId: string;
}) {
  if (!evidence) return <>{text}</>;
  const start = Math.max(0, evidence.start - offset);
  const end = Math.min(text.length, evidence.end - offset);
  if (end <= start) return <>{text}</>;
  return (
    <>
      {text.slice(0, start)}
      <mark className="evidence-mark" data-testid={testId}>
        {text.slice(start, end)}
      </mark>
      {text.slice(end)}
    </>
  );
}

export function ReportPage() {
  const { confirmed, resetCase } = useCase();
  const { search, navigate } = useRouter();
  const showExample = search.get('example') === '1';
  const [evidence, setEvidence] = useState<Highlight | null>(null);
  const [returnTarget, setReturnTarget] = useState<'estimate-title' | 'analysis-title'>(
    'analysis-title',
  );
  const [materialExpanded, setMaterialExpanded] = useState(false);

  // 确认稿变化（修改、换图、移除、清空）后旧证据立即失效
  useEffect(() => {
    setEvidence(null);
  }, [confirmed?.text]);

  // 点击证据时展开长确认稿并滚到原文；用户看完可用“返回结论”回到对应区块
  useEffect(() => {
    if (!evidence) return;
    setMaterialExpanded(true);
    const target = document.getElementById('material-title');
    target?.scrollIntoView?.({ block: 'start' });
  }, [evidence]);

  function handleHighlight(
    range: Highlight | null,
    target: 'estimate-title' | 'analysis-title',
  ) {
    setReturnTarget(target);
    setEvidence(range);
  }

  function backToConclusion() {
    const target = document.getElementById(returnTarget);
    target?.scrollIntoView?.({ block: 'start' });
    target?.focus?.();
  }

  if (showExample) {
    return (
      <div className="report">
        <ExampleWalkthrough />
        <div className="report__actions">
          {confirmed ? (
            <Link to="/report" className="btn btn--ghost">
              返回我的材料
            </Link>
          ) : (
            <Link to="/" className="btn btn--ghost">
              返回首页
            </Link>
          )}
          <Link to="/workspace" className="btn btn--primary">
            开始整理材料
          </Link>
        </div>
      </div>
    );
  }

  if (!confirmed) {
    return (
      <div className="report">
        <header className="page-head">
          <p className="eyebrow">材料回看</p>
          <h1>暂无已确认材料</h1>
          <p className="lead">
            刷新页面或直接打开回看页时，当前会话里还没有已确认的材料。请回到工作台重新整理并确认。
          </p>
        </header>
        <section className="panel empty-state" aria-labelledby="empty-title">
          <h2 id="empty-title" className="panel__title">
            当前会话没有可回看的内容
          </h2>
          <p>
            材料只保存在内存里，刷新或关闭标签页就会清空。工作台里的文字与截图草稿也不会写入本地存储。
          </p>
          <div className="empty-state__actions">
            <button type="button" className="btn btn--primary" onClick={() => navigate('/workspace')}>
              回工作台
            </button>
            <Link to="/report?example=1" className="btn btn--ghost">
              查看人工示例
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const isImage = confirmed.mode === 'image';
  const baseText = confirmed.baseText;
  const supplementText = confirmed.supplementText;
  const supplementOffset = baseText.length + 1;
  const totalLength =
    baseText.trim().length + (supplementText ? supplementText.trim().length : 0);
  const materialIsLong = totalLength > 500;
  const materialCollapsed = materialIsLong && !materialExpanded;

  return (
    <div className="report">
      <header className="page-head report__head">
        <div>
          <p className="eyebrow">材料回看</p>
          <h1>已确认材料</h1>
          <p className="lead">
            先核对材料，再看答案。原文保留，补充条款单独标注来源；需要调整时返回工作台修改。
          </p>
          <ul className="report__meta">
            <li>来源：{isImage ? '截图材料（已确认文字）' : '文字材料'}</li>
            <li>确认稿：{totalLength} 字符</li>
            <li>证据：原文可定位</li>
          </ul>
        </div>
        <Link to="/workspace" className="btn btn--ghost report__reanalyze">
          返回修改材料
        </Link>
      </header>

      <div className="report__layout">
        <div className="report__column report__column--source">
          <section className="panel" aria-labelledby="material-title">
            <h2 id="material-title" className="panel__title" tabIndex={-1}>
              提交内容
            </h2>
            <dl className="meta-grid">
              <div>
                <dt>来源类型</dt>
                <dd data-testid="source-type">{isImage ? '截图材料（已确认文字）' : '文字材料'}</dd>
              </div>
              <div>
                <dt>提交文字</dt>
                <dd>
                  {totalLength} 字符{supplementText ? '（含补充条款）' : ''}
                </dd>
              </div>
              {isImage ? (
                <div>
                  <dt>截图文件</dt>
                  <dd>
                    {confirmed.imageName}
                    {confirmed.imageSize !== null ? ` · ${formatBytes(confirmed.imageSize)}` : ''}
                  </dd>
                </div>
              ) : null}
            </dl>

            {isImage && confirmed.imageUrl ? (
              <details className="preview-details">
                <summary>查看截图（{confirmed.imageName}）</summary>
                <figure className="preview preview--report">
                  <img
                    src={confirmed.imageUrl}
                    alt={`本次提交的截图：${confirmed.imageName ?? ''}`}
                  />
                  <figcaption className="preview__caption">
                    当前会话内的截图预览，刷新后不会保留。
                  </figcaption>
                </figure>
              </details>
            ) : null}

            <div className="material-block">
              <div className="material-block__head">
                <h3 className="material-block__label">
                  {isImage ? '截图确认文字（原始材料）' : '原文（原始材料）'}
                </h3>
                {evidence ? (
                  <button type="button" className="btn btn--small btn--ghost" onClick={backToConclusion}>
                    返回结论
                  </button>
                ) : null}
              </div>
              <pre
                className={`material-text${materialCollapsed ? ' material-text--clamped' : ''}`}
                data-testid="confirmed-text"
              >
                <HighlightedText
                  text={baseText}
                  offset={0}
                  evidence={evidence}
                  testId="evidence-highlight"
                />
              </pre>
              {supplementText ? (
                <div className="material-supplement">
                  <h3 className="material-block__label">
                    补充条款（你在回看页补充，未包含在原始材料中）
                  </h3>
                  <pre className="material-text" data-testid="supplement-text">
                    <HighlightedText
                      text={supplementText}
                      offset={supplementOffset}
                      evidence={evidence}
                      testId="evidence-highlight-supplement"
                    />
                  </pre>
                </div>
              ) : null}
              {materialIsLong ? (
                <button
                  type="button"
                  className="btn btn--small btn--ghost material-block__toggle"
                  aria-expanded={materialExpanded}
                  onClick={() => setMaterialExpanded((current) => !current)}
                >
                  {materialExpanded ? '收起确认稿' : `展开完整确认稿（${totalLength} 字符）`}
                </button>
              ) : null}
              <p className="hint">
                点击结论或试算中的“定位原文”，可在这里高亮对应文字；原文仍按纯文本显示。
              </p>
            </div>
          </section>

          <SupplementForm />
        </div>

        <div className="report__column report__column--result">
          <SubscriptionEstimate
            materialText={confirmed.text}
            assumption={confirmed.assumption}
            onHighlight={(range) => handleHighlight(range, 'estimate-title')}
          />

          <AnalysisPanel
            materialText={confirmed.text}
            sourceType={confirmed.mode}
            onHighlight={(range) => handleHighlight(range, 'analysis-title')}
          />

          <div className="report__actions">
            <button type="button" className="btn btn--ghost" onClick={() => navigate('/workspace')}>
              返回修改
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                resetCase();
                navigate('/workspace');
              }}
            >
              清空并开始新案例
            </button>
            <Link to="/report?example=1" className="btn btn--ghost">
              查看人工示例
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
