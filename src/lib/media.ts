import mime from "mime";
import { createReadStream, createWriteStream } from "node:fs";
import { randomUUID } from "node:crypto";
import { cp, lstat, mkdir, open, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// process.env first so the docker compose `environment:` block takes effect at runtime -
// import.meta.env is inlined at build time, but is the only place `astro dev` loads .env into
export const ROOT_DIR = resolve(process.env.ROOT_DIR || import.meta.env.ROOT_DIR || "./files");
export const THUMBS_DIR = resolve(process.env.THUMBS_DIR || import.meta.env.THUMBS_DIR || "./.thumbs");

const HIDDEN_NAMES = new Set(["$RECYCLE.BIN", "System Volume Information"]);

export const trashRootFor = async (absPath: string): Promise<string> => {
  const { dev } = await lstat(absPath);
  const segs = absToRootRel(absPath).split("/").filter(seg => seg.length > 0);
  for (let i = 0; i < segs.length; i++) {
    if ((await stat(join(ROOT_DIR, ...segs.slice(0, i)))).dev === dev) return segs.slice(0, i).join("/");
  }
  return segs.slice(0, -1).join("/");
};

export const trashDirFor = (trashRoot: string): string =>
  join(ROOT_DIR, ...trashRoot.split("/").filter(seg => seg.length > 0), ".trash");

export class InvalidPathError extends Error {}
export class EntryExistsError extends Error {}

export const resolveInDir = (root: string, relPath: string): string => {
  const segs = relPath.split("/").filter(seg => seg.length > 0);
  if (segs.some(seg => seg === "." || seg === ".."))
    throw new InvalidPathError(`path traversal rejected: ${relPath}`);
  if (segs.includes(".trash")) throw new InvalidPathError(`path is reserved: ${relPath}`);

  const full = resolve(join(root, ...segs));
  if (full !== root && !full.startsWith(root + sep)) throw new InvalidPathError(`path escapes root: ${relPath}`);

  return full;
};

export const rootDirFor = (user?: { homeDir: string | null } | null): string =>
  user?.homeDir ? resolveInDir(ROOT_DIR, user.homeDir) : ROOT_DIR;

export const absToRootRel = (absPath: string): string => relative(ROOT_DIR, absPath).split(sep).join("/");

export const homeRelative = (homeDir: string | null, rootRelPath: string): string | null => {
  if (!homeDir) return rootRelPath;
  const homeSegs = homeDir.split("/").filter(Boolean);
  const pathSegs = rootRelPath.split("/").filter(Boolean);
  if (homeSegs.length > pathSegs.length || homeSegs.some((seg, i) => pathSegs[i] !== seg)) return null;
  return pathSegs.slice(homeSegs.length).join("/");
};

export const validateHomeDir = async (relPath: string): Promise<string> => {
  const normalized = relPath.split("/").filter(Boolean).join("/");
  const abs = resolveInDir(ROOT_DIR, normalized);
  const st = await stat(abs).catch(() => null);
  if (!st || !st.isDirectory()) throw new InvalidPathError(`"${normalized}" is not a folder`);
  return normalized;
};

export const mimeTypeOf = (filename: string): string => mime.getType(filename) ?? "application/octet-stream";

export type TFileEntry = { name: string; size: number; mtime: number };
export type TDirListing = { dirs: string[]; files: TFileEntry[] };

export const listDir = async (root: string, relPath: string): Promise<TDirListing> => {
  const dirPath = resolveInDir(root, relPath);
  const entries = await readdir(dirPath, { withFileTypes: true });

  const dirs: string[] = [];
  const fileNames: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || HIDDEN_NAMES.has(entry.name)) continue;

    const target = entry.isSymbolicLink() ? await stat(join(dirPath, entry.name)).catch(() => null) : entry;
    if (target?.isDirectory()) dirs.push(entry.name);
    else if (target?.isFile()) fileNames.push(entry.name);
  }

  const files = await Promise.all(
    fileNames.map(async name => {
      const stats = await stat(join(dirPath, name));
      return { name, size: stats.size, mtime: stats.mtimeMs };
    })
  );

  dirs.sort((a, b) => a.localeCompare(b));
  files.sort((a, b) => a.name.localeCompare(b.name));

  return { dirs, files };
};

export const createFolder = async (root: string, relPath: string): Promise<void> => {
  const dirPath = resolveInDir(root, relPath);
  if (dirPath === root) throw new InvalidPathError("cannot create the root directory");
  await mkdir(dirPath);
};

export const moveEntry = async (root: string, fromRelPath: string, toRelPath: string): Promise<void> => {
  const fromPath = resolveInDir(root, fromRelPath);
  const toPath = resolveInDir(root, toRelPath);
  if (fromPath === root || toPath === root) throw new InvalidPathError("cannot move the root directory");
  if (toPath === fromPath || toPath.startsWith(fromPath + sep))
    throw new InvalidPathError("cannot move an item into itself");

  const destExists = await stat(toPath)
    .then(() => true)
    .catch(() => false);
  if (destExists) throw new EntryExistsError(`"${toRelPath}" already exists`);

  try {
    await rename(fromPath, toPath);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    // rename() can't cross filesystems
    try {
      await cp(fromPath, toPath, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    } catch (copyErr) {
      await rm(toPath, { recursive: true, force: true }).catch(() => {});
      throw copyErr;
    }
    await rm(fromPath, { recursive: true, force: true });
  }
};

const isFree = (path: string): Promise<boolean> => stat(path).then(() => false, () => true);

const claimIfFree = (path: string): Promise<boolean> =>
  open(path, "wx").then(
    fh => fh.close().then(() => true),
    e => {
      if (e.code === "EEXIST") return false;
      throw e;
    }
  );

export const uniqueName = async (
  dirPath: string,
  baseName: string,
  take: (path: string) => Promise<boolean> = isFree
): Promise<string> => {
  const dot = baseName.lastIndexOf(".");
  const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
  const ext = dot > 0 ? baseName.slice(dot) : "";

  let name = baseName;
  for (let n = 2; !(await take(join(dirPath, name))); n++) {
    name = `${stem} (${n})${ext}`;
  }
  return name;
};

export const writeUploadedFile = async (
  root: string,
  relPath: string,
  body: ReadableStream<Uint8Array>
): Promise<{ path: string; size: number }> => {
  const requested = resolveInDir(root, relPath);
  if (requested === root) throw new InvalidPathError("a file name is required");

  const dirPath = dirname(requested);
  await mkdir(dirPath, { recursive: true });

  const tempPath = join(dirPath, `.bowser-upload-${randomUUID()}`);
  try {
    await pipeline(Readable.fromWeb(body as never), createWriteStream(tempPath));
    const { size } = await stat(tempPath);
    const destPath = join(dirPath, await uniqueName(dirPath, basename(requested), claimIfFree));
    try {
      await rename(tempPath, destPath);
    } catch (e) {
      await rm(destPath, { force: true }).catch(() => {});
      throw e;
    }
    return { path: destPath, size };
  } finally {
    await rm(tempPath, { force: true }).catch(() => {});
  }
};

export const serveFile = async (filePath: string, request: Request): Promise<Response> => {
  let fileStat;
  try {
    fileStat = await stat(filePath);
  } catch {
    return new Response(null, { status: 404 });
  }
  if (!fileStat.isFile()) return new Response(null, { status: 404 });

  const mimeType = mimeTypeOf(filePath);
  const range = request.headers.get("range");

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416 });

    const start = match[1] ? parseInt(match[1], 10) : 0;
    const end = match[2] ? parseInt(match[2], 10) : fileStat.size - 1;

    if (start > end || end >= fileStat.size) {
      return new Response(null, { status: 416, headers: { "content-range": `bytes */${fileStat.size}` } });
    }

    const stream = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: {
        "content-type": mimeType,
        "content-length": String(end - start + 1),
        "content-range": `bytes ${start}-${end}/${fileStat.size}`,
        "accept-ranges": "bytes"
      }
    });
  }

  const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": mimeType,
      "content-length": String(fileStat.size),
      "accept-ranges": "bytes",
      "cache-control": "private, max-age=3600"
    }
  });
};
