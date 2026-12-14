/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    user?: import("./lib/users").TUser;
    sessionToken?: string;
  }
}

// showDirectoryPicker isn't in TS's lib.dom.d.ts yet
interface DirectoryPickerOptions {
  id?: string;
  mode?: "read" | "readwrite";
  startIn?: FileSystemHandle | "desktop" | "documents" | "downloads" | "music" | "pictures" | "videos";
}

interface Window {
  showDirectoryPicker?(options?: DirectoryPickerOptions): Promise<FileSystemDirectoryHandle>;
}
