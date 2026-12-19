import { useEffect, useState } from 'react';
import { TEXT_MAX } from '../lib/text';
import { useCase } from '../state/CaseContext';

/**
 * 补充续费条款入口。
 * 核对后把「原文 + 补充条款」合并成新的确认稿，补充内容单独标注来源；
 * 只更新内存，不自动调用模型。
 */
export function SupplementForm() {
  const { confirmed, confirmSupplement, removeSupplement } = useCase();
  const [draft, setDraft] = useState('');
  const [assumption, setAssumption] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(confirmed?.supplementText ?? '');
    setAssumption(confirmed?.assumption ?? '');
    setError(null);
  }, [confirmed?.baseText, confirmed?.supplementText, confirmed?.assumption]);

  if (!confirmed) return null;

  const trimmed = draft.trim();
  const supplementLength = trimmed.length;
  const nextLength = confirmed.baseText.length + (supplementLength > 0 ? supplementLength + 1 : 0);

  function handleConfirm() {
    const result = confirmSupplement(draft, assumption);
    setError(result.ok ? null : result.message);
  }

  function handleRemove() {
    const result = removeSupplement();
    setError(result.ok ? null : result.message);
  }

  return (
    <section className="panel supplement-panel" aria-labelledby="supplement-title" data-testid="supplement-panel">
      <div className="supplement-panel__head">
        <div>
          <p className="eyebrow">补充证据</p>
          <h2 id="supplement-title" className="panel__title">
            补充续费条款
          </h2>
        </div>
        <span className="badge badge--pending">本地补充</span>
      </div>
      <p className="field__desc">
        把续费页、扣款页或聊天里看到的补充条款粘进来。核对后会形成新的确认稿：原始材料保留，补充内容单独标注来源。
      </p>

      <div className="field">
        <label className="field__label" htmlFor="renewal-text">
          补充条款文字
        </label>
        <textarea
          id="renewal-text"
          className="textarea"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          rows={4}
          placeholder="例如：次月起每月29.90元，可随时关闭自动续费。"
          aria-describedby="renewal-text-desc renewal-text-meta"
        />
        <p className="field__desc" id="renewal-text-desc">
          补充文字同样需要 1–4,000 字符；与原文合计也不能超过 4,000 字符。
        </p>
        <div className="field__meta" id="renewal-text-meta">
          <span className={supplementLength > TEXT_MAX ? 'counter counter--over' : 'counter'}>
            {supplementLength.toLocaleString('zh-CN')} / {TEXT_MAX.toLocaleString('zh-CN')} 字符
          </span>
          <span className="field__note">只存于当前会话</span>
        </div>
      </div>

      <div className="field">
        <label className="field__label" htmlFor="renewal-assumption">
          试算假设价（元/月，可选）
        </label>
        <input
          id="renewal-assumption"
          className="input"
          value={assumption}
          onChange={(event) => {
            setAssumption(event.target.value);
            setError(null);
          }}
          inputMode="decimal"
          placeholder="例如 19.90"
          aria-describedby="renewal-assumption-desc"
        />
        <p className="field__desc" id="renewal-assumption-desc">
          只用于本地试算并标为「用户假设」，不写入确认稿，也不会发送给模型；补充条款里已有续费价时以条款为准。
        </p>
      </div>

      <div className="supplement-panel__actions">
        <button type="button" className="btn btn--small btn--primary" onClick={handleConfirm}>
          核对并更新确认稿
        </button>
        {confirmed.supplementText ? (
          <button type="button" className="btn btn--small btn--ghost" onClick={handleRemove}>
            移除补充条款
          </button>
        ) : null}
      </div>
      <p className="hint">
        核对后会得到 {nextLength} 字符的新确认稿（原文 {confirmed.baseText.length} 字符
        {supplementLength > 0 ? `，补充 ${supplementLength} 字符` : ''}）。旧报告、引用与试算立即作废；
        分析不会自动重跑，也不会自动发送。
      </p>
      {error ? (
        <p className="form-error" role="alert" data-testid="supplement-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}
