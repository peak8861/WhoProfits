import { describe, expect, it } from 'vitest';
import { TEXT_MAX, validateMaterialText } from './text';

describe('validateMaterialText', () => {
  it('拒绝空字符串', () => {
    const result = validateMaterialText('');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('不能为空');
  });

  it('拒绝只有空白的字符串', () => {
    const result = validateMaterialText('  \n\t  ');
    expect(result.ok).toBe(false);
  });

  it('去除首尾空白并保留中间内容', () => {
    const result = validateMaterialText('  报名页标价 299 元。\n');
    expect(result).toEqual({ ok: true, value: '报名页标价 299 元。' });
  });

  it('接受 1 个字符', () => {
    const result = validateMaterialText('真');
    expect(result).toEqual({ ok: true, value: '真' });
  });

  it(`接受 ${TEXT_MAX} 个字符`, () => {
    const value = 'a'.repeat(TEXT_MAX);
    const result = validateMaterialText(value);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(TEXT_MAX);
  });

  it(`拒绝 ${TEXT_MAX + 1} 个字符且不静默截断`, () => {
    const result = validateMaterialText('a'.repeat(TEXT_MAX + 1));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('4001');
      expect(result.message).toContain('超出上限');
    }
  });

  it('去除首尾空白后再判断上限', () => {
    const padded = `   ${'a'.repeat(TEXT_MAX)}   `;
    expect(validateMaterialText(padded).ok).toBe(true);
  });
});
