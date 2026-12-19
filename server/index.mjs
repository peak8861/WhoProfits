import { createAppServer } from './server.mjs';
import {
  createOpenAIAdapter,
  describeConfiguration,
  NOT_CONFIGURED_MESSAGE,
} from './model/openai.mjs';

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '0.0.0.0';
const adapter = createOpenAIAdapter(process.env);
const configInfo = describeConfiguration(process.env);

const server = createAppServer({ adapter, configInfo });

server.listen(port, host, () => {
  console.log(`[whoprofits] http://${host}:${port}`);
  if (configInfo.configured) {
    const source =
      configInfo.keySource === 'deepseek' ? 'DEEPSEEK_API_KEY' : 'WHOPROFITS_LLM_API_KEY';
    console.log(
      `[whoprofits] 模型适配器：${configInfo.provider} · ${configInfo.model} · ${configInfo.baseHost}` +
        `（凭据来自 ${source}，仅存于服务端环境变量）`,
    );
    return;
  }
  if (configInfo.issue) {
    console.log(`[whoprofits] 模型配置不可用：${configInfo.issue.message}`);
    console.log('[whoprofits] 分析接口会返回 503，页面不会生成任何分析结果。');
    return;
  }
  console.log(`[whoprofits] ${NOT_CONFIGURED_MESSAGE}`);
  console.log('[whoprofits] 分析接口会返回 503，页面不会生成任何分析结果。');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
