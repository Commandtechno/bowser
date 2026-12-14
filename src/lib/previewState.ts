import type { TFileEntry } from "./media";

export type TPreviewItem = {
  currentPath: string[];
  files: TFileEntry[];
  index: number;
};

let current: TPreviewItem | null = null;

export const getPreviewItem = (): TPreviewItem | null => current;

export const openPreview = (item: TPreviewItem) => {
  current = item;
  window.dispatchEvent(new CustomEvent("previewChange"));
};

export const stepPreview = (delta: number) => {
  if (!current) return;
  const index = current.index + delta;
  if (index < 0 || index >= current.files.length) return;
  current = { ...current, index };
  window.dispatchEvent(new CustomEvent("previewChange"));
};

export const closePreview = () => {
  if (!current) return;
  current = null;
  window.dispatchEvent(new CustomEvent("previewChange"));
};
