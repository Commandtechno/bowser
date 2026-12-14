import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import sharp, { type Sharp } from "sharp";
import { absToRootRel, resolveInDir, THUMBS_DIR } from "./media";
import type { MediaKind } from "./mediaKind";
import { extractAudioCover, extractPdfPage, extractVideoFrame, openRawPreview } from "./preview";

const THUMB_SIZE = 300;

const FAIL_SUFFIX = ".fail";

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

const inFlight = new Map<string, Promise<Buffer | null>>();
const limit = makeLimiter(4);

const writeAtomic = async (path: string, data: Buffer | string): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${randomUUID()}`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, path);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
};

export const thumbCachePath = (sourcePath: string): string =>
  resolveInDir(THUMBS_DIR, absToRootRel(sourcePath)) + ".webp";

export const previewCachePath = (sourcePath: string): string =>
  resolveInDir(THUMBS_DIR, absToRootRel(sourcePath)) + ".preview.jpg";

export const getCachedDerivative = async (opts: {
  sourcePath: string;
  cachePath: string;
  sourceMtimeMs: number;
  generate: () => Promise<Buffer>;
}): Promise<Buffer | null> => {
  const { sourcePath, cachePath, sourceMtimeMs, generate } = opts;

  const cachedStat = await stat(cachePath).catch(() => null);
  if (cachedStat && cachedStat.mtimeMs >= sourceMtimeMs) return readFile(cachePath);

  const failStat = await stat(cachePath + FAIL_SUFFIX).catch(() => null);
  if (failStat && failStat.mtimeMs >= sourceMtimeMs) return null;

  const existing = inFlight.get(cachePath);
  if (existing) return existing;

  const task = limit(async (): Promise<Buffer | null> => {
    const st = await stat(cachePath).catch(() => null);
    if (st && st.mtimeMs >= sourceMtimeMs) return readFile(cachePath);

    let buffer: Buffer;
    try {
      buffer = await generate();
    } catch (e) {
      console.warn(`derivative generation failed for ${sourcePath}:`, e);
      await writeAtomic(cachePath + FAIL_SUFFIX, "").catch(() => {});
      return null;
    }

    await writeAtomic(cachePath, buffer).catch(e => console.warn(`caching derivative failed for ${sourcePath}:`, e));
    await rm(cachePath + FAIL_SUFFIX, { force: true }).catch(() => {});
    return buffer;
  }).finally(() => inFlight.delete(cachePath));

  inFlight.set(cachePath, task);
  return task;
};

export const buildThumb = async (sourcePath: string, kind: MediaKind): Promise<Buffer> => {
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
};
