import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { validateMaterialText, TEXT_MAX } from '../lib/text';

export type MaterialMode = 'text' | 'image';

type ConfirmResult = { ok: true } | { ok: false; message: string };

export type ImageDraft = {
  file: File;
  /** 预览用对象 URL，替换或移除时必须释放 */
  url: string;
  name: string;
  size: number;
};

export type ConfirmedMaterial = {
  mode: MaterialMode;
  /** 已确认的完整文字：原文 +（可选）补充条款，用于分析与引用定位 */
  text: string;
  /** 原始材料文字，保留来源边界 */
  baseText: string;
  /** 用户在回看页补充的续费条款，单独标注来源 */
  supplementText: string | null;
  /** 用户填写的试算假设价（元），只用于本地试算，不写入确认稿 */
  assumption: string | null;
  imageUrl: string | null;
  imageName: string | null;
  imageSize: number | null;
};

type CaseState = {
  mode: MaterialMode;
  textDraft: string;
  imageDraft: ImageDraft | null;
  supplementDraft: string;
  confirmed: ConfirmedMaterial | null;
};

type CaseContextValue = CaseState & {
  hasDrafts: boolean;
  setMode: (mode: MaterialMode) => void;
  setTextDraft: (value: string) => void;
  setImageDraft: (file: File) => void;
  removeImage: () => void;
  setSupplementDraft: (value: string) => void;
  clearDrafts: () => void;
  confirmMaterial: () => ConfirmResult;
  confirmSupplement: (renewalText: string, assumptionText: string) => ConfirmResult;
  removeSupplement: () => ConfirmResult;
  resetCase: () => void;
};

const INITIAL_STATE: CaseState = {
  mode: 'text',
  textDraft: '',
  imageDraft: null,
  supplementDraft: '',
  confirmed: null,
};

const CaseContext = createContext<CaseContextValue | null>(null);

/**
 * 材料全部保存在内存里：不写 localStorage / IndexedDB，也不发起任何网络请求。
 * 刷新页面等同于开启新会话，已确认内容与草稿都会被清空。
 */
export function CaseProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CaseState>(INITIAL_STATE);
  const stateRef = useRef(state);
  stateRef.current = state;

  const setMode = useCallback((mode: MaterialMode) => {
    setState((current) => ({ ...current, mode }));
  }, []);

  /**
   * 草稿一旦变化，已确认材料就与当前内容不一致，必须失效并释放它独占的截图 URL。
   * 仅切换输入标签不调用这里，因此切换标签不会让确认失效。
   */
  const invalidateConfirmed = useCallback(() => {
    const { confirmed } = stateRef.current;
    if (!confirmed) return;
    if (confirmed.imageUrl) {
      URL.revokeObjectURL(confirmed.imageUrl);
    }
    setState((current) => (current.confirmed ? { ...current, confirmed: null } : current));
  }, []);

  const setTextDraft = useCallback(
    (textDraft: string) => {
      invalidateConfirmed();
      setState((current) => ({ ...current, textDraft }));
    },
    [invalidateConfirmed],
  );

  const setImageDraft = useCallback(
    (file: File) => {
      const previous = stateRef.current.imageDraft;
      if (previous) {
        URL.revokeObjectURL(previous.url);
      }
      invalidateConfirmed();
      const url = URL.createObjectURL(file);
      setState((current) => ({
        ...current,
        imageDraft: { file, url, name: file.name, size: file.size },
      }));
    },
    [invalidateConfirmed],
  );

  const removeImage = useCallback(() => {
    const previous = stateRef.current.imageDraft;
    if (previous) {
      URL.revokeObjectURL(previous.url);
    }
    invalidateConfirmed();
    setState((current) => ({ ...current, imageDraft: null }));
  }, [invalidateConfirmed]);

  const setSupplementDraft = useCallback(
    (supplementDraft: string) => {
      invalidateConfirmed();
      setState((current) => ({ ...current, supplementDraft }));
    },
    [invalidateConfirmed],
  );

  const clearDrafts = useCallback(() => {
    const previous = stateRef.current.imageDraft;
    if (previous) {
      URL.revokeObjectURL(previous.url);
    }
    invalidateConfirmed();
    setState((current) => ({
      ...current,
      textDraft: '',
      imageDraft: null,
      supplementDraft: '',
    }));
  }, [invalidateConfirmed]);

  const confirmMaterial = useCallback((): ConfirmResult => {
    const current = stateRef.current;
    const rawText = current.mode === 'text' ? current.textDraft : current.supplementDraft;
    const validation = validateMaterialText(rawText);
    if (!validation.ok) {
      if (current.mode === 'image' && rawText.trim().length === 0) {
        return { ok: false, message: '请补录截图中的关键文字（1–4,000 字符）后再确认。' };
      }
      return validation;
    }

    if (current.mode === 'image' && !current.imageDraft) {
      return { ok: false, message: '请先选择一张截图，补录文字不能代替截图本身。' };
    }

    const previousConfirmed = current.confirmed;
    if (previousConfirmed?.imageUrl) {
      URL.revokeObjectURL(previousConfirmed.imageUrl);
    }

    let imageUrl: string | null = null;
    let imageName: string | null = null;
    let imageSize: number | null = null;

    if (current.mode === 'image' && current.imageDraft) {
      imageUrl = URL.createObjectURL(current.imageDraft.file);
      imageName = current.imageDraft.name;
      imageSize = current.imageDraft.size;
    }

    setState((latest) => ({
      ...latest,
      confirmed: {
        mode: current.mode,
        text: validation.value,
        baseText: validation.value,
        supplementText: null,
        assumption: null,
        imageUrl,
        imageName,
        imageSize,
      },
    }));

    return { ok: true };
  }, []);

  /**
   * 把补充续费条款合并成新的确认稿：
   * - 原文保留在 baseText，补充内容单独保存并标注来源；
   * - 补充后总长度仍受 1–4,000 字符约束；
   * - 只更新内存状态，不自动调用模型；旧分析、引用与试算随 text 变化立即作废。
   */
  const confirmSupplement = useCallback(
    (renewalText: string, assumptionText: string): ConfirmResult => {
      const current = stateRef.current;
      const confirmed = current.confirmed;
      if (!confirmed) {
        return { ok: false, message: '当前没有可补充的确认稿，请先确认材料。' };
      }

      const validation = validateMaterialText(renewalText);
      if (!validation.ok) {
        return {
          ok: false,
          message:
            renewalText.trim().length === 0
              ? '请填写补充条款（1–4,000 字符）后再核对。'
              : validation.message,
        };
      }

      const rawAssumption = assumptionText.trim();
      if (rawAssumption.length > 0 && !/^\d{1,7}(?:\.\d{1,2})?$/.test(rawAssumption)) {
        return { ok: false, message: '试算假设价需为数字（最多两位小数），或留空。' };
      }

      const combined = `${confirmed.baseText}\n${validation.value}`;
      if (combined.length > TEXT_MAX) {
        return {
          ok: false,
          message: `补充后确认稿共 ${combined.length} 字符，超出 ${TEXT_MAX} 字符上限，请精简补充内容。`,
        };
      }

      const nextAssumption = rawAssumption.length > 0 ? rawAssumption : null;
      setState((latest) =>
        latest.confirmed
          ? {
              ...latest,
              confirmed: {
                ...latest.confirmed,
                text: combined,
                supplementText: validation.value,
                assumption: nextAssumption,
              },
            }
          : latest,
      );

      return { ok: true };
    },
    [],
  );

  /** 移除补充条款，恢复为原始材料的确认稿；旧报告同样立即作废 */
  const removeSupplement = useCallback((): ConfirmResult => {
    const current = stateRef.current;
    if (!current.confirmed) {
      return { ok: false, message: '当前没有可修改的确认稿。' };
    }
    if (current.confirmed.supplementText === null) {
      return { ok: false, message: '当前确认稿没有补充条款。' };
    }

    setState((latest) =>
      latest.confirmed
        ? {
            ...latest,
            confirmed: {
              ...latest.confirmed,
              text: latest.confirmed.baseText,
              supplementText: null,
              assumption: null,
            },
          }
        : latest,
    );

    return { ok: true };
  }, []);

  const resetCase = useCallback(() => {
    const current = stateRef.current;
    if (current.imageDraft) {
      URL.revokeObjectURL(current.imageDraft.url);
    }
    if (current.confirmed?.imageUrl) {
      URL.revokeObjectURL(current.confirmed.imageUrl);
    }
    setState(INITIAL_STATE);
  }, []);

  const hasDrafts =
    state.textDraft.length > 0 ||
    state.imageDraft !== null ||
    state.supplementDraft.length > 0;

  const value = useMemo<CaseContextValue>(
    () => ({
      ...state,
      hasDrafts,
      setMode,
      setTextDraft,
      setImageDraft,
      removeImage,
      setSupplementDraft,
      clearDrafts,
      confirmMaterial,
      confirmSupplement,
      removeSupplement,
      resetCase,
    }),
    [
      state,
      hasDrafts,
      setMode,
      setTextDraft,
      setImageDraft,
      removeImage,
      setSupplementDraft,
      clearDrafts,
      confirmMaterial,
      confirmSupplement,
      removeSupplement,
      resetCase,
    ],
  );

  return <CaseContext.Provider value={value}>{children}</CaseContext.Provider>;
}

export function useCase(): CaseContextValue {
  const value = useContext(CaseContext);
  if (!value) {
    throw new Error('useCase 必须在 CaseProvider 内使用');
  }
  return value;
}
