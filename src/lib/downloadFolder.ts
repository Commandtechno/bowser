import { showToast } from "./toast";

export type TListResult = { dirs: string[]; files: { name: string }[] };
export type TListFn = (relPath: string) => Promise<TListResult>;
export type TFileUrlFn = (relPath: string) => string;

export const supportsFolderDownload = (): boolean => typeof window.showDirectoryPicker === "function";

export const downloadFolder = async (rootName: string, list: TListFn, fileUrl: TFileUrlFn): Promise<void> => {
  const walk = async (relPath: string, dirHandle: FileSystemDirectoryHandle): Promise<void> => {
    const { dirs, files } = await list(relPath);

    for (const file of files) {
      const filePath = relPath ? `${relPath}/${file.name}` : file.name;

      const res = await fetch(fileUrl(filePath), { cache: "no-store" });
      if (!res.ok || !res.body) throw new Error(`failed to download "${filePath}"`);

      const fileHandle = await dirHandle.getFileHandle(file.name, { create: true });
      const writable = await fileHandle.createWritable();
      await res.body.pipeTo(writable);
    }

    for (const dir of dirs) {
      const childPath = relPath ? `${relPath}/${dir}` : dir;
      const childHandle = await dirHandle.getDirectoryHandle(dir, { create: true });
      await walk(childPath, childHandle);
    }
  };

  try {
    if (!window.showDirectoryPicker) throw new Error("folder download is not supported in this browser");
    const pickedHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    const rootHandle = await pickedHandle.getDirectoryHandle(rootName, { create: true });
    await walk("", rootHandle);
    showToast(`"${rootName}" downloaded`, "success");
  } catch (e) {
    if ((e as { name?: string } | undefined)?.name === "AbortError") return;
    console.error(e);
    showToast(`failed to download "${rootName}"`, "error");
  }
};
