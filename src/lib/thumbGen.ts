import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import sharp, { type Sharp } from "sharp";
import { absToRootRel, resolveInDir, THUMBS_DIR } from "./media";
import { classifyMedia, type MediaKind } from "./mediaKind";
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

const state = {
  inFlight: new Map<string, Promise<Buffer | null>>(),
  interactive: makeLimiter(4),
  warm: makeLimiter(2)
};

export const thumbCachePath = (sourcePath: string): string =>
  resolveInDir(THUMBS_DIR, absToRootRel(sourcePath)) + ".webp";

export const previewCachePath = (sourcePath: string): string =>
  resolveInDir(THUMBS_DIR, absToRootRel(sourcePath)) + ".preview.jpg";

export const getCachedDerivative = async (opts: {
  sourcePath: string;
  cachePath: string;
  sourceMtimeMs: number;
  warm?: boolean;
  generate: () => Promise<Buffer>;
}): Promise<Buffer | null> => {
  const { sourcePath, cachePath, sourceMtimeMs, warm, generate } = opts;

  const cachedStat = await stat(cachePath).catch(() => null);
  if (cachedStat && cachedStat.mtimeMs >= sourceMtimeMs) return readFile(cachePath);

  const failStat = await stat(cachePath + FAIL_SUFFIX).catch(() => null);
  if (failStat && failStat.mtimeMs >= sourceMtimeMs) return null;

  const existing = state.inFlight.get(cachePath);
  if (existing) return existing;

  const limiter = warm ? state.warm : state.interactive;
  const task = limiter(async (): Promise<Buffer | null> => {
    const st = await stat(cachePath).catch(() => null);
    if (st && st.mtimeMs >= sourceMtimeMs) return readFile(cachePath);

    let buffer: Buffer;
    try {
      buffer = await generate();
    } catch (e) {
      console.warn(`derivative generation failed for ${sourcePath}:`, e);
      await mkdir(dirname(cachePath), { recursive: true }).catch(() => {});
      await writeFile(cachePath + FAIL_SUFFIX, "").catch(() => {});
      return null;
    }

    await mkdir(dirname(cachePath), { recursive: true });
    await writeFile(cachePath, buffer);
    await rm(cachePath + FAIL_SUFFIX, { force: true }).catch(() => {});
    return buffer;
  }).finally(() => state.inFlight.delete(cachePath));

  state.inFlight.set(cachePath, task);
  return task;
};

// Removes the children rather than THUMBS_DIR itself, which may be a mount point (docker volume).
export const clearThumbCache = async (): Promise<void> => {
  const names = await readdir(THUMBS_DIR).catch(() => []);
  await Promise.all(names.map(name => rm(join(THUMBS_DIR, name), { recursive: true, force: true })));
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

const WARM_MAX = 300;

export const warmRawThumbs = (dirAbsPath: string, fileNames: string[]): void => {
  const rawNames = fileNames.filter(name => classifyMedia(name) === "raw").slice(0, WARM_MAX);

  void Promise.all(
    rawNames.map(async name => {
      const sourcePath = join(dirAbsPath, name);
      try {
        const sourceStat = await stat(sourcePath);
        await getCachedDerivative({
          sourcePath,
          cachePath: thumbCachePath(sourcePath),
          sourceMtimeMs: sourceStat.mtimeMs,
          warm: true,
          generate: () => buildThumb(sourcePath, "raw")
        });
      } catch {}
    })
  );
};
