export type TUploadStatus = "queued" | "uploading" | "done" | "error" | "cancelled";

export type TUploadItem = {
  id: number;
  file: File;
  relPath: string;
  status: TUploadStatus;
  loaded: number;
  size: number;
  error?: string;
};

type TDroppedEntry = { file: File; dirSegs: string[] };

const MAX_CONCURRENT = 4;

let items: TUploadItem[] = [];
let nextId = 1;
let activeCount = 0;
const xhrs = new Map<number, XMLHttpRequest>();

type TListener = () => void;
const listeners = new Set<TListener>();

let notifyScheduled = false;
const notify = (): void => {
  if (notifyScheduled) return;
  notifyScheduled = true;
  requestAnimationFrame(() => {
    notifyScheduled = false;
    for (const fn of listeners) fn();
  });
};

export const subscribe = (fn: TListener): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const getItems = (): TUploadItem[] => items;

const isSettled = (status: TUploadStatus): boolean => status !== "queued" && status !== "uploading";

const dirtyParents = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const scheduleFlush = (): void => {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (dirtyParents.size === 0) return;
    const parents = [...dirtyParents];
    dirtyParents.clear();
    window.dispatchEvent(new CustomEvent<{ parents: string[] }>("fsChanged", { detail: { parents } }));
  }, 200);
};

const pump = (): void => {
  while (activeCount < MAX_CONCURRENT) {
    const next = items.find(it => it.status === "queued");
    if (!next) return;
    start(next);
  }
};

const parseError = (xhr: XMLHttpRequest): string => {
  try {
    const body = JSON.parse(xhr.responseText) as { error?: string };
    if (body?.error) return body.error;
  } catch {}
  return `upload failed (${xhr.status || "network error"})`;
};

const settle = (item: TUploadItem, status: "done" | "error" | "cancelled", error?: string): void => {
  item.status = status;
  item.error = error;
  xhrs.delete(item.id);
  activeCount--;
  if (status === "done") dirtyParents.add(item.relPath.split("/").slice(0, -1).join("/"));
  notify();
  scheduleFlush();
  pump();
};

const start = (item: TUploadItem): void => {
  item.status = "uploading";
  activeCount++;
  notify();

  const xhr = new XMLHttpRequest();
  xhrs.set(item.id, xhr);
  xhr.open("PUT", `/api/upload?path=${encodeURIComponent(item.relPath)}`);

  xhr.upload.onprogress = e => {
    if (!e.lengthComputable) return;
    item.loaded = e.loaded;
    notify();
  };

  xhr.onload = () => {
    if (xhr.status >= 200 && xhr.status < 300) {
      item.loaded = item.size;
      settle(item, "done");
      return;
    }
    settle(item, "error", parseError(xhr));
  };

  xhr.onerror = () => settle(item, "error", "network error");
  xhr.onabort = () => settle(item, "cancelled");

  xhr.send(item.file);
};

const enqueue = (targetDir: string[], entries: TDroppedEntry[]): void => {
  if (entries.length === 0) return;

  for (const { file, dirSegs } of entries) {
    items.push({
      id: nextId++,
      file,
      relPath: [...targetDir, ...dirSegs, file.name].join("/"),
      status: "queued",
      loaded: 0,
      size: file.size
    });
  }

  notify();
  pump();
};

export const enqueueFiles = (targetDir: string[], files: Iterable<File>): void => {
  const entries: TDroppedEntry[] = [];
  for (const file of files) {
    if (file.name.startsWith(".")) continue;
    entries.push({ file, dirSegs: [] });
  }
  enqueue(targetDir, entries);
};

export const enqueueFileListWithPaths = (targetDir: string[], files: Iterable<File>): void => {
  const entries: TDroppedEntry[] = [];
  for (const file of files) {
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    const segs = relPath ? relPath.split("/").filter(Boolean) : [file.name];
    if (segs.some(seg => seg.startsWith("."))) continue;
    entries.push({ file, dirSegs: segs.slice(0, -1) });
  }
  enqueue(targetDir, entries);
};

// FileSystemDirectoryReader.readEntries must be called repeatedly until it returns an empty
// batch - a single call isn't guaranteed to return every child, especially in large folders
const readAllEntries = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> =>
  new Promise((resolve, reject) => {
    const all: FileSystemEntry[] = [];
    const readBatch = () => {
      reader.readEntries(batch => {
        if (batch.length === 0) {
          resolve(all);
          return;
        }
        all.push(...batch);
        readBatch();
      }, reject);
    };
    readBatch();
  });

const collectEntry = async (entry: FileSystemEntry, dirSegs: string[]): Promise<TDroppedEntry[]> => {
  if (entry.name.startsWith(".")) return [];

  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    return [{ file, dirSegs }];
  }

  if (entry.isDirectory) {
    const children = await readAllEntries((entry as FileSystemDirectoryEntry).createReader());
    const nested = await Promise.all(children.map(child => collectEntry(child, [...dirSegs, entry.name])));
    return nested.flat();
  }

  return [];
};

export const enqueueDrop = async (targetDir: string[], dataTransfer: DataTransfer): Promise<void> => {
  const dtItems = [...dataTransfer.items].filter(it => it.kind === "file");

  const topEntries = dtItems.map(it => it.webkitGetAsEntry?.() ?? null);
  if (topEntries.some(e => e === null)) {
    enqueueFiles(targetDir, dataTransfer.files);
    return;
  }

  const nested = await Promise.all(topEntries.map(e => collectEntry(e!, [])));
  enqueue(targetDir, nested.flat());
};

export const cancelItem = (id: number): void => {
  const item = items.find(it => it.id === id);
  if (!item) return;
  if (item.status === "uploading") {
    xhrs.get(id)?.abort();
    return;
  }
  if (item.status === "queued") {
    item.status = "cancelled";
    notify();
  }
};

export const retryItem = (id: number): void => {
  const item = items.find(it => it.id === id);
  if (!item || item.status !== "error") return;
  item.loaded = 0;
  item.status = "queued";
  item.error = undefined;
  notify();
  pump();
};

export const removeItem = (id: number): void => {
  const item = items.find(it => it.id === id);
  if (item && !isSettled(item.status)) cancelItem(id);
  items = items.filter(it => it.id !== id);
  notify();
};

export const clearAll = (): void => {
  for (const item of items) if (item.status === "uploading") xhrs.get(item.id)?.abort();
  items = [];
  notify();
};

export const clearFinished = (): void => {
  items = items.filter(it => !isSettled(it.status));
  notify();
};
