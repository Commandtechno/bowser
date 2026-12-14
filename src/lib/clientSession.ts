import { canWrite, isValidRole } from "./roles";

const { userId, role, previewMode } = document.documentElement.dataset;

export const currentUserId = Number(userId);
export const isAdmin = role === "admin";
export const initialPreviewMode = previewMode === "lightbox" ? "lightbox" : "panel";

export const canWriteClient = (): boolean => isValidRole(role) && canWrite({ role });
