/** 分析流程中的可预期错误：区分“模型输出不合格”和“上游调用失败”。 */
export class AnalysisError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.name = 'AnalysisError';
    this.code = code;
    this.status = status;
  }
}

export class AdapterError extends Error {
  constructor(kind, message, status = 502) {
    super(message);
    this.name = 'AdapterError';
    this.kind = kind;
    this.status = status;
  }
}
