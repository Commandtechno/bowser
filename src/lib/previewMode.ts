export const PREVIEW_MODES: { id: string; label: string }[] = [
  { id: "lightbox", label: "lightbox" },
  { id: "panel", label: "side panel" }
];

export const isPreviewMode = (id: unknown): id is string =>
  typeof id === "string" && PREVIEW_MODES.some(m => m.id === id);
