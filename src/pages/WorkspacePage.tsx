import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { Link, useRouter } from '../router';
import { useCase, type MaterialMode } from '../state/CaseContext';
import { decodeImage, formatBytes, IMAGE_ACCEPT, validateImageMeta } from '../lib/image';
import { TEXT_MAX, validateMaterialText } from '../lib/text';
import { recognizeImage } from '../ocr/recognize';

type OcrState =
  | { phase: 'idle' }
  | { phase: 'loading' | 'recognizing'; progress: number; message: string }
  | { phase: 'done'; text: string; durationMs: number }
  | { phase: 'empty'; durationMs: number }
  | { phase: 'failed'; message: string };

const TABS: Array<{ mode: MaterialMode; label: string; hint: string }> = [
  { mode: 'text', label: '文字材料', hint: '粘贴或输入宣传文字' },
  { mode: 'image', label: '截图材料', hint: '选择截图并补录文字' },
];

export function WorkspacePage() {
  const {
    mode,
    textDraft,
    imageDraft,
    supplementDraft,
    confirmed,
    hasDrafts,
    setMode,
    setTextDraft,
    setImageDraft,
    removeImage,
    setSupplementDraft,
    clearDrafts,
    confirmMaterial,
  } = useCase();
  const { navigate, search } = useRouter();

  const [imageError, setImageError] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [ocrState, setOcrState] = useState<OcrState>({ phase: 'idle' });
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [supplementTouched, setSupplementTouched] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Record<MaterialMode, HTMLButtonElement | null>>({
    text: null,
    image: null,
  });
  const decodeRequestRef = useRef(0);
  const ocrJobRef = useRef(0);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const modeAppliedRef = useRef(false);

  // 首页的“粘贴文字 / 选择截图”通过 ?mode= 直达对应输入方式，只应用一次
  useEffect(() => {
    if (modeAppliedRef.current) return;
    modeAppliedRef.current = true;
    const requested = search.get('mode');
    if (requested === 'text' || requested === 'image') {
      setMode(requested);
    }
  }, [search, setMode]);

  // 异步识别完成时需要读取最新的补录内容与“用户是否已编辑”标记，避免闭包读到旧值
  const supplementRef = useRef(supplementDraft);
  supplementRef.current = supplementDraft;
  const supplementTouchedRef = useRef(supplementTouched);
  supplementTouchedRef.current = supplementTouched;

  const ocrBusy = ocrState.phase === 'loading' || ocrState.phase === 'recognizing';

  const ocrStatusText = (() => {
    switch (ocrState.phase) {
      case 'idle':
        return imageDraft
          ? '尚未识别。点击“识别截图文字”，或直接手动补录。'
          : '选择截图后可识别文字。';
      case 'loading':
      case 'recognizing':
        return `${ocrState.message} · ${Math.round(ocrState.progress * 100)}%`;
      case 'done':
        return `识别完成 · 用时 ${(ocrState.durationMs / 1000).toFixed(1)} 秒 · ${ocrState.text.length} 字符`;
      case 'empty':
        return `未识别到文字（用时 ${(ocrState.durationMs / 1000).toFixed(1)} 秒）。截图可能过于模糊，可重试或手动补录。`;
      case 'failed': {
        const reason = ocrState.message.replace(/[。．.!！]+$/, '');
        return `识别失败：${reason}。可重试，或直接手动补录。`;
      }
    }
  })();

  // 离开工作台时中止识别，旧任务的结果不会再回填
  useEffect(
    () => () => {
      ocrJobRef.current += 1;
      ocrAbortRef.current?.abort();
      ocrAbortRef.current = null;
    },
    [],
  );

  /** 换图、移除、清空时调用：让所有在途识别失效，并复位识别状态 */
  function resetOcrForImageChange() {
    ocrJobRef.current += 1;
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    setOcrState({ phase: 'idle' });
    setOcrNotice(null);
    setSupplementTouched(false);
  }

  const textCheck = validateMaterialText(textDraft);
  const supplementCheck = validateMaterialText(supplementDraft);
  const textLength = textDraft.trim().length;
  const supplementLength = supplementDraft.trim().length;

  // 草稿一旦改动，上一次确认失败的原因就过期了
  useEffect(() => {
    setFormError(null);
  }, [mode, textDraft, supplementDraft, imageDraft]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % TABS.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = TABS.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    const nextMode = TABS[nextIndex].mode;
    setMode(nextMode);
    setImageError(null);
    tabRefs.current[nextMode]?.focus();
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    const metaError = validateImageMeta(file);
    if (metaError) {
      setImageError(metaError);
      input.value = '';
      return;
    }

    const requestId = decodeRequestRef.current + 1;
    decodeRequestRef.current = requestId;
    setImageBusy(true);
    setImageError(null);

    const probeUrl = URL.createObjectURL(file);
    try {
      await decodeImage(probeUrl);
      if (decodeRequestRef.current !== requestId) return;
      resetOcrForImageChange();
      if (supplementRef.current.trim() !== '') {
        setOcrNotice('补录框里仍是上一张截图的文字，请核对或清空后再识别；识别结果不会覆盖已有文字。');
      }
      setImageDraft(file);
    } catch (error) {
      if (decodeRequestRef.current !== requestId) return;
      setImageError(error instanceof Error ? error.message : '图片无法解码，请换一张截图。');
    } finally {
      URL.revokeObjectURL(probeUrl);
      if (decodeRequestRef.current === requestId) {
        setImageBusy(false);
        input.value = '';
      }
    }
  }

  function handleRemoveImage() {
    decodeRequestRef.current += 1;
    setImageBusy(false);
    setImageError(null);
    resetOcrForImageChange();
    removeImage();
  }

  function handleClearAll() {
    decodeRequestRef.current += 1;
    setImageBusy(false);
    setImageError(null);
    setFormError(null);
    resetOcrForImageChange();
    if (fileInputRef.current) fileInputRef.current.value = '';
    clearDrafts();
  }

  function handleCancelOcr() {
    ocrJobRef.current += 1;
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    setOcrState({ phase: 'idle' });
    setOcrNotice('已取消识别，可以重试或继续手动补录。');
  }

  async function handleStartOcr() {
    if (!imageDraft || ocrBusy) return;

    const jobId = ocrJobRef.current + 1;
    ocrJobRef.current = jobId;
    ocrAbortRef.current?.abort();
    const controller = new AbortController();
    ocrAbortRef.current = controller;
    const startedAt = performance.now();
    setOcrNotice(null);
    setOcrState({ phase: 'loading', progress: 0, message: '正在准备识别' });

    const outcome = await recognizeImage(imageDraft.file, {
      signal: controller.signal,
      onProgress: (progress) => {
        if (ocrJobRef.current !== jobId) return;
        setOcrState({
          phase: progress.phase,
          progress: progress.progress,
          message: progress.message,
        });
      },
    });

    // 换图、移除、清空或离开后，jobId 已变化：丢弃旧任务结果
    if (ocrJobRef.current !== jobId) return;

    const durationMs = Math.round(performance.now() - startedAt);

    if (!outcome.ok) {
      if (outcome.cancelled) return;
      setOcrState({ phase: 'failed', message: outcome.message });
      return;
    }

    const text = outcome.text.trim();
    if (!text) {
      setOcrState({ phase: 'empty', durationMs });
      return;
    }

    // 用户已经编辑过补录文字时，绝不自动覆盖
    if (!supplementTouchedRef.current && supplementRef.current.trim() === '') {
      setSupplementDraft(text);
      setOcrNotice('识别完成，已填入下方补录框，可直接编辑。');
    } else {
      setOcrNotice('识别完成。你已有编辑中的文字，结果未被覆盖，可手动取用。');
    }
    setOcrState({ phase: 'done', text, durationMs });
  }

  function applyOcrText(text: string) {
    setSupplementDraft(text);
    setSupplementTouched(true);
    setOcrNotice('已用识别结果替换补录文字，可继续编辑。');
  }

  function handleConfirm() {
    const result = confirmMaterial();
    if (result.ok) {
      navigate('/report');
      return;
    }
    setFormError(result.message);
  }

  return (
    <div className="workspace">
      <header className="page-head">
        <p className="eyebrow">工作台</p>
        <h1>整理一份宣传材料</h1>
        <p className="lead">
          粘贴宣传文字，或选择一张截图并在本机识别、校对。确认后先回看原文，再决定是否发起分析。
        </p>
      </header>

      <div className="workspace__layout">
        <section className="panel editor" aria-label="材料编辑区">
          <div className={`tabs tabs--${mode}`} role="tablist" aria-label="材料输入方式">
            <span className="tabs__indicator" aria-hidden="true" />
            {TABS.map((tab, index) => (
              <button
                key={tab.mode}
                ref={(element) => {
                  tabRefs.current[tab.mode] = element;
                }}
                type="button"
                role="tab"
                id={`tab-${tab.mode}`}
                aria-selected={mode === tab.mode}
                aria-controls={`panel-${tab.mode}`}
                tabIndex={mode === tab.mode ? 0 : -1}
                className={`tab${mode === tab.mode ? ' tab--active' : ''}`}
                onClick={() => {
                  setMode(tab.mode);
                  setImageError(null);
                }}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                <span className="tab__label">{tab.label}</span>
                <span className="tab__hint">{tab.hint}</span>
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id="panel-text"
            aria-labelledby="tab-text"
            hidden={mode !== 'text'}
            className="tab-panel"
          >
            <div className="field">
              <label className="field__label" htmlFor="material-text">
                材料文字
              </label>
              <p className="field__desc" id="material-text-desc">
                粘贴宣传页、报名页或聊天记录里的原始文字。首尾空白会被去除，留存内容需为 1–4,000 字符。
              </p>
              <textarea
                id="material-text"
                className="textarea"
                value={textDraft}
                onChange={(event) => setTextDraft(event.target.value)}
                aria-describedby="material-text-desc material-text-meta"
                rows={12}
                placeholder="例如：星芽训练营，报名页标价 299 元。通过阿禾专属链接报名。"
              />
              <div className="field__meta" id="material-text-meta">
                <span className={textLength > TEXT_MAX ? 'counter counter--over' : 'counter'}>
                  {textLength.toLocaleString('zh-CN')} / {TEXT_MAX.toLocaleString('zh-CN')} 字符（去除首尾空白）
                </span>
                <span className="field__note">只在当前会话保留</span>
              </div>
              {textDraft.length > 0 && !textCheck.ok ? (
                <p className="field__error" role="alert">
                  {textDraft.trim().length === 0
                    ? '去除首尾空白后为空，请补充有效文字。'
                    : textCheck.message}
                </p>
              ) : null}
            </div>
          </div>

          <div
            role="tabpanel"
            id="panel-image"
            aria-labelledby="tab-image"
            hidden={mode !== 'image'}
            className="tab-panel"
          >
            <div className="callout" role="note">
              截图只在本机浏览器里识别，结果会填入下方补录框，可以逐句校对。识别空白、失败或语言包加载失败时，可重试或直接手动补录。
            </div>

            <div className="field">
              <label className="field__label" htmlFor="shot-input">
                {imageDraft ? '替换截图' : '选择截图'}
              </label>
              <p className="field__desc" id="shot-input-desc">
                单张 PNG、JPEG 或 WebP，文件需大于 0 字节且不超过 5 MiB。选择新文件会替换当前截图。
              </p>
              <input
                ref={fileInputRef}
                id="shot-input"
                className="file-input"
                type="file"
                accept={IMAGE_ACCEPT}
                onChange={handleFileChange}
                aria-describedby="shot-input-desc"
                disabled={imageBusy}
              />
              {imageBusy ? (
                <p className="field__note" role="status">
                  正在校验图片…
                </p>
              ) : null}
              {imageError ? (
                <p className="field__error" role="alert" data-testid="image-error">
                  {imageError}
                </p>
              ) : null}
            </div>

            {imageDraft ? (
              <figure className={`preview${ocrBusy ? ' preview--scanning' : ''}`}>
                <img src={imageDraft.url} alt={`已选择的截图：${imageDraft.name}`} />
                {ocrBusy ? <span className="ocr-scan" aria-hidden="true" /> : null}
                <figcaption className="preview__caption">
                  <span className="preview__name">{imageDraft.name}</span>
                  <span className="preview__size">{formatBytes(imageDraft.size)}</span>
                </figcaption>
                <div className="preview__actions">
                  <button
                    type="button"
                    className="btn btn--small btn--ghost"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    替换截图
                  </button>
                  <button
                    type="button"
                    className="btn btn--small btn--ghost"
                    onClick={handleRemoveImage}
                  >
                    移除截图
                  </button>
                </div>
              </figure>
            ) : (
              <p className="empty-preview">尚未选择截图。</p>
            )}

            <section className="ocr-panel" aria-labelledby="ocr-title" data-testid="ocr-panel">
              <div className="ocr-panel__head">
                <h3 id="ocr-title" className="ocr-panel__title">
                  截图文字识别
                </h3>
                <span className="badge badge--pending">本机识别</span>
              </div>
              <p className="field__desc">
                在浏览器内用中文模型识别截图，结果可编辑。识别失败、结果空白或语言包加载失败时，可重试或继续手动补录。
              </p>
              <div className="ocr-panel__actions">
                <button
                  type="button"
                  className="btn btn--small btn--ghost"
                  onClick={handleStartOcr}
                  disabled={!imageDraft || ocrBusy || imageBusy}
                  data-testid="ocr-start"
                >
                  {ocrBusy
                    ? '识别中…'
                    : ocrState.phase === 'idle'
                      ? '识别截图文字'
                      : '重新识别'}
                </button>
                {ocrBusy ? (
                  <button type="button" className="btn btn--small btn--ghost" onClick={handleCancelOcr}>
                    取消识别
                  </button>
                ) : null}
              </div>
              {ocrBusy ? (
                <div
                  className="ocr-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(ocrState.progress * 100)}
                  aria-label="截图文字识别进度"
                >
                  <span style={{ width: `${Math.round(ocrState.progress * 100)}%` }} />
                </div>
              ) : null}
              <p className="ocr-status" role="status" aria-live="polite" data-testid="ocr-status">
                {ocrStatusText}
              </p>
              {ocrNotice ? <p className="ocr-notice">{ocrNotice}</p> : null}
              {ocrState.phase === 'done' ? (
                <div className="ocr-result" data-testid="ocr-result">
                  <div className="ocr-result__head">
                    <span>识别文本（{ocrState.text.length} 字符）</span>
                    {supplementDraft.trim() !== ocrState.text ? (
                      <button
                        type="button"
                        className="btn btn--small btn--ghost"
                        onClick={() => applyOcrText(ocrState.text)}
                      >
                        用识别结果替换补录文字
                      </button>
                    ) : null}
                  </div>
                  <pre className="ocr-result__text">{ocrState.text}</pre>
                </div>
              ) : null}
              <p className="hint ocr-panel__meta">
                截图在本机识别，不会发送给模型服务；补录文字只在当前会话保留。
              </p>
            </section>

            <div className="field">
              <label className="field__label" htmlFor="shot-text">
                补录截图文字（必填）
              </label>
              <p className="field__desc" id="shot-text-desc">
                把截图中的关键文字录入或校对，用于回看与后续分析。补录文字同样需要 1–4,000 字符。
              </p>
              <textarea
                id="shot-text"
                className="textarea"
                value={supplementDraft}
                onChange={(event) => {
                  setSupplementDraft(event.target.value);
                  setSupplementTouched(event.target.value.trim().length > 0);
                  setOcrNotice(null);
                }}
                aria-describedby="shot-text-desc shot-text-meta"
                rows={8}
                placeholder="按截图内容逐句录入，例如：报名页显示“限时价 299 元”。"
              />
              <div className="field__meta" id="shot-text-meta">
                <span
                  className={supplementLength > TEXT_MAX ? 'counter counter--over' : 'counter'}
                >
                  {supplementLength.toLocaleString('zh-CN')} / {TEXT_MAX.toLocaleString('zh-CN')} 字符（去除首尾空白）
                </span>
                <span className="field__note">必须补录有效文字才能确认</span>
              </div>
              {supplementDraft.length > 0 && !supplementCheck.ok ? (
                <p className="field__error" role="alert">
                  {supplementDraft.trim().length === 0
                    ? '去除首尾空白后为空，请补录有效文字。'
                    : supplementCheck.message}
                </p>
              ) : null}
            </div>
          </div>

          <div className="editor__actions">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={handleClearAll}
              disabled={!hasDrafts}
            >
              清空全部草稿
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={handleConfirm}
              disabled={imageBusy}
            >
              确认材料
            </button>
          </div>
          <p className="hint editor__hint">
            清空会同时移除文字与截图两类草稿。材料仅存于当前会话，刷新后不保留。
          </p>
          {formError ? (
            <p className="form-error" role="alert" data-testid="form-error">
              {formError}
            </p>
          ) : null}
        </section>

        <aside className="side" aria-label="状态与入口">
          <section className="panel side__panel">
            <h2 className="panel__title">当前状态</h2>
            <dl className="status-list">
              <div>
                <dt>输入方式</dt>
                <dd>{mode === 'text' ? '文字材料' : '截图材料'}</dd>
              </div>
              <div>
                <dt>文字草稿</dt>
                <dd>{textDraft.length > 0 ? `${textLength} 字符` : '空'}</dd>
              </div>
              <div>
                <dt>截图草稿</dt>
                <dd>{imageDraft ? imageDraft.name : '空'}</dd>
              </div>
              <div>
                <dt>已确认材料</dt>
                <dd>{confirmed ? '有，可回看' : '暂无'}</dd>
              </div>
            </dl>
            {confirmed ? (
              <p className="side__link">
                <Link to="/report">查看已确认材料</Link>
              </p>
            ) : null}
          </section>

          <section className="panel side__panel">
            <h2 className="panel__title">不确定怎么写？</h2>
            <p>先看一份人工编写的虚构案例，了解四类卡片和证据等级。</p>
            <p className="side__link">
              <Link to="/report?example=1">查看人工示例</Link>
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
