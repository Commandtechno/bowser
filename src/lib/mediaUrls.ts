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
  const fileUrl = `/api/file?path=${encodeURIComponent(key)}`;
  const thumbUrl = `/api/thumb?path=${encodeURIComponent(key)}`;
  const kind = classifyMedia(file.name);

  const isRaw = kind === "raw";
  const isCode = kind === "code";
  const isPdf = kind === "pdf";
  const viewUrl = isRaw
    ? `/api/preview?path=${encodeURIComponent(key)}`
    : isCode
      ? `/api/code?path=${encodeURIComponent(key)}`
      : isPdf
        ? `/pdf?path=${encodeURIComponent(key)}`
        : fileUrl;

  return { key, kind, fileUrl, thumbUrl, viewUrl, isCode, isPdf, indirect: isRaw || isCode || isPdf };
};
