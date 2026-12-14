import type { Stats } from "node:fs";
import sharp, { type Sharp } from "sharp";
import type { MediaKind } from "./mediaKind";
import { extractAudioCover, extractPdfPage, extractVideoFrame, openRawPreview } from "./preview";

const THUMB_SIZE = 300;
const PREVIEW_MAX_DIMENSION = 2048;

const makeLimiter = (max: number) => {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>(res => waiting.push(res));
    else active++;
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
};

const limit = makeLimiter(4);

export const derivativeCacheHeaders = (sourceStat: Stats): Record<string, string> => ({
  etag: `W/"${sourceStat.size}-${Math.trunc(sourceStat.mtimeMs)}"`,
  "cache-control": "private, max-age=3600"
});

export const buildThumb = (sourcePath: string, kind: MediaKind): Promise<Buffer> =>
  limit(async () => {
    let image: Sharp;
    if (kind === "raw") image = await openRawPreview(sourcePath);
    else if (kind === "video") image = sharp(await extractVideoFrame(sourcePath));
    else if (kind === "audio") image = sharp(await extractAudioCover(sourcePath));
    else if (kind === "pdf") image = sharp(await extractPdfPage(sourcePath));
    else image = sharp(sourcePath).autoOrient();

    return image
      .resize(THUMB_SIZE, THUMB_SIZE, { fit: "inside", withoutEnlargement: true })
      .webp()
      .toBuffer();
  });

export const buildRawPreview = (sourcePath: string): Promise<Buffer> =>
  limit(async () => {
    const image = await openRawPreview(sourcePath);
    return image
      .resize(PREVIEW_MAX_DIMENSION, PREVIEW_MAX_DIMENSION, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer();
  });
