import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  IMAGE_ACCEPT,
  IMAGE_MAX_BYTES,
  validateImageMeta,
} from './image';

describe('validateImageMeta', () => {
  it('接受 PNG、JPEG、WebP', () => {
    expect(validateImageMeta({ type: 'image/png', size: 1024 })).toBeNull();
    expect(validateImageMeta({ type: 'image/jpeg', size: 1024 })).toBeNull();
    expect(validateImageMeta({ type: 'image/webp', size: 1024 })).toBeNull();
  });

  it('拒绝其他类型', () => {
    expect(validateImageMeta({ type: 'image/gif', size: 1024 })).toContain('不支持的文件类型');
    expect(validateImageMeta({ type: 'application/pdf', size: 1024 })).toContain('不支持的文件类型');
    expect(validateImageMeta({ type: '', size: 1024 })).toContain('不支持的文件类型');
  });

  it('拒绝 0 字节文件', () => {
    expect(validateImageMeta({ type: 'image/png', size: 0 })).toContain('0 字节');
  });

  it('接受恰好 5 MiB，拒绝超过 5 MiB', () => {
    expect(validateImageMeta({ type: 'image/png', size: IMAGE_MAX_BYTES })).toBeNull();
    expect(validateImageMeta({ type: 'image/png', size: IMAGE_MAX_BYTES + 1 })).toContain(
      '超过 5 MiB 上限',
    );
  });

  it('accept 属性与支持的类型一致', () => {
    expect(IMAGE_ACCEPT).toBe('image/png,image/jpeg,image/webp');
  });

  it('格式化文件大小', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(2048)).toBe('2.0 KiB');
    expect(formatBytes(IMAGE_MAX_BYTES)).toBe('5.00 MiB');
  });
});
