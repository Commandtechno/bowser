import { canWrite, isValidRole } from "./roles";

const { userId, role } = document.documentElement.dataset;

export const currentUserId = Number(userId);
export const isAdmin = role === "admin";

export const canWriteClient = (): boolean => isValidRole(role) && canWrite({ role });
