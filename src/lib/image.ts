export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_MAX_LABEL = '5 MiB';
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',');

const TYPE_LABELS: Record<string, string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

/**
 * 文件元信息校验：类型必须是 PNG / JPEG / WebP，大小必须大于 0 且不超过 5 MiB。
 * 返回 null 表示元信息通过，仍需再做一次可解码性校验。
 */
export function validateImageMeta(file: { type: string; size: number }): string | null {
  const type = file.type;

  if (!type || !(IMAGE_TYPES as readonly string[]).includes(type)) {
    const typeLabel = TYPE_LABELS[type] ?? (type || '未知类型');
    return `不支持的文件类型（${typeLabel}）。当前仅支持 PNG、JPEG、WebP 截图。`;
  }

  if (file.size <= 0) {
    return '这个文件是空的（0 字节），无法读取，请重新选择截图。';
  }

  if (file.size > IMAGE_MAX_BYTES) {
    return `图片大小 ${formatBytes(file.size)}，超过 ${IMAGE_MAX_LABEL} 上限，请压缩或重新截图。`;
  }

  return null;
}

/** 用真实图片解码验证文件可读性；失败说明文件损坏或不是有效图片。 */
export function decodeImage(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve();
      } else {
        reject(new Error('图片尺寸为 0，内容可能已损坏。'));
      }
    };
    img.onerror = () => reject(new Error('图片无法解码，文件可能已损坏。'));
    img.src = url;
  });
}
