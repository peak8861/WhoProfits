export const TEXT_MIN = 1;
export const TEXT_MAX = 4000;

export type TextValidation =
  | { ok: true; value: string }
  | { ok: false; message: string };

/**
 * 文字材料校验：先去除首尾空白，再校验长度 1–4,000 字符。
 * 空白内容一律拒绝，超长内容不做静默截断。
 */
export function validateMaterialText(raw: string): TextValidation {
  const value = raw.trim();

  if (value.length < TEXT_MIN) {
    return { ok: false, message: '请先粘贴或输入材料文字，去除首尾空白后不能为空。' };
  }

  if (value.length > TEXT_MAX) {
    return {
      ok: false,
      message: `当前 ${value.length} 字符，超出上限 ${TEXT_MAX} 字符，请删减后再确认。`,
    };
  }

  return { ok: true, value };
}
