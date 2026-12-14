import type { TFileEntry } from "./media";
import { classifyMedia, type MediaKind } from "./mediaKind";

export type TMediaUrls = {
  key: string;
  kind: MediaKind;
  fileUrl: string;
  thumbUrl: string;
  viewUrl: string;
  isCode: boolean;
  isPdf: boolean;
  indirect: boolean;
};

export const getMediaUrls = (currentPath: string[], file: TFileEntry): TMediaUrls => {
  const key = [...currentPath, file.name].join("/");
  const query = `path=${encodeURIComponent(key)}&v=${file.mtime}`;
  const fileUrl = `/api/file?${query}`;
  const thumbUrl = `/api/thumb?${query}`;
  const kind = classifyMedia(file.name);

  const isRaw = kind === "raw";
  const isCode = kind === "code";
  const isPdf = kind === "pdf";
  const viewUrl = isRaw
    ? `/api/preview?${query}`
    : isCode
      ? `/api/code?${query}`
      : isPdf
        ? `/pdf?${query}`
        : fileUrl;

  return { key, kind, fileUrl, thumbUrl, viewUrl, isCode, isPdf, indirect: isRaw || isCode || isPdf };
};
