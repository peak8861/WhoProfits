import { useState } from 'react';
import { MoneyFlowChart } from '../components/charts/MoneyFlowChart';
import { Link, useRouter } from '../router';
import { useCase } from '../state/CaseContext';

export function HomePage() {
  const { setTextDraft } = useCase();
  const { navigate } = useRouter();
  const [draft, setDraft] = useState('');
  const trimmed = draft.trim();

  function startWithText() {
    if (trimmed.length === 0) return;
    setTextDraft(trimmed);
    navigate('/workspace?mode=text');
  }

  return (
    <div className="home">
      <section className="hero hero--split" aria-labelledby="home-title">
        <div className="hero__copy">
          <p className="eyebrow">钱路透镜 · 看清一笔宣传的费用</p>
          <h1 id="home-title">首月 9.90 元，一年要付多少？</h1>
          <p className="lead">
            一张截图或一段宣传，找出收费条款、推广线索和还没说清的费用。
          </p>

          <div className="hero__composer">
            <label className="field__label" htmlFor="home-material">
              直接粘贴一段宣传文字
            </label>
            <textarea
              id="home-material"
              className="textarea hero__textarea"
              rows={3}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="例如：首月9.90元，次月起每月29.90元，连续包月。"
            />
            <div className="hero__actions">
              <button
                type="button"
                className="btn btn--primary"
                onClick={startWithText}
                disabled={trimmed.length === 0}
              >
                带入工作台
              </button>
              <Link to="/workspace?mode=text" className="btn btn--ghost">
                粘贴文字
              </Link>
              <Link to="/workspace?mode=image" className="btn btn--ghost">
                选择截图
              </Link>
              <Link to="/report?example=1" className="btn btn--ghost">
                查看人工示例
              </Link>
            </div>
          </div>

          <p className="hint">
            右侧是虚构的资金关系演示，与你的材料和分析结果完全隔离；“首月 9.90 元”只是示意，
            不会套用到你的结果，所有金额都只来自你确认的材料。
          </p>
        </div>

        <div className="hero__visual">
          <MoneyFlowChart />
        </div>
      </section>

      <section className="steps" aria-label="你可以得到什么">
        <article className="step">
          <span className="step__index">01</span>
          <h2>先看收费条款</h2>
          <p>首月价、续费价和自动续费，能按条款算清的就给出合计；缺少续费价时直接说算不出。</p>
        </article>
        <article className="step">
          <span className="step__index">02</span>
          <h2>再看推广线索</h2>
          <p>专属链接只作为推广线索，不会自动画成收款方，也不会默认存在分佣。</p>
        </article>
        <article className="step">
          <span className="step__index">03</span>
          <h2>最后看未知项</h2>
          <p>谁收款、谁分佣、实际到账和净利润，材料没写就保持未知，并列出最该追问的问题。</p>
        </article>
      </section>

      <section className="panel privacy" aria-labelledby="privacy-title">
        <h2 id="privacy-title" className="panel__title">
          材料怎么处理
        </h2>
        <ul className="scope__list">
          <li>截图只在本机浏览器里识别，识别结果可以逐句校对。</li>
          <li>材料保存在当前会话的内存里，刷新即清空，不写入本地存储。</li>
          <li>
            只有你点“开始分析”并确认后，确认稿文字才会经同源服务端转交给已配置的模型服务；截图与草稿不会发送。
          </li>
        </ul>
      </section>
    </div>
  );
}
