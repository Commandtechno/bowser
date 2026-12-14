import { and, desc, eq, getTableColumns, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { db } from "./db";
import { auditLog, users } from "./db/schema";
import { homeRelative, InvalidPathError, ROOT_DIR, resolveInDir, trashDirFor, trashRootFor, uniqueName } from "./media";
import { nowS } from "./time";

const trashQuery = () =>
  db
    .select({ ...getTableColumns(auditLog), username: users.username })
    .from(auditLog)
    .innerJoin(users, eq(users.id, auditLog.userId));

export type TTrashRow = Awaited<ReturnType<typeof trashQuery>>[number];

export type TDeleteDetail = { trashId: string; trashRoot?: string; isDir: boolean; size: number | null };

export class TrashEntryError extends Error {}

const activeTrash = and(eq(auditLog.action, "delete"), isNull(auditLog.undoneAt), isNull(auditLog.purgedAt));

export const listActiveTrash = (): Promise<TTrashRow[]> => trashQuery().where(activeTrash).orderBy(desc(auditLog.id));

const getActiveTrashRow = async (id: number): Promise<TTrashRow> => {
  const [row] = await trashQuery().where(and(eq(auditLog.id, id), activeTrash));
  if (!row) throw new TrashEntryError("not in trash");
  return row;
};

const trashPathOf = (row: TTrashRow): string => {
  const { trashId, trashRoot = "" } = JSON.parse(row.detail!) as TDeleteDetail;
  return join(trashDirFor(trashRoot), trashId);
};

export const scopeTrashRows = (rows: TTrashRow[], homeDir: string | null): TTrashRow[] => {
  if (!homeDir) return rows;
  return rows.flatMap(row => {
    const path = homeRelative(homeDir, row.path);
    return path === null ? [] : [{ ...row, path }];
  });
};

export const softDelete = async (userId: number, path: string): Promise<void> => {
  const targetPath = resolveInDir(ROOT_DIR, path);
  if (targetPath === ROOT_DIR) throw new InvalidPathError("cannot delete the root directory");

  const st = await stat(targetPath);
  const isDir = st.isDirectory();
  const trashId = randomUUID();
  const trashRoot = await trashRootFor(targetPath);
  const trashDir = trashDirFor(trashRoot);
  await mkdir(trashDir, { recursive: true });

  const detail: TDeleteDetail = { trashId, trashRoot, isDir, size: isDir ? null : st.size };
  const [{ id }] = await db
    .insert(auditLog)
    .values({ userId, action: "delete", path, detail: JSON.stringify(detail) })
    .returning({ id: auditLog.id });

  try {
    await rename(targetPath, join(trashDir, trashId));
  } catch (e) {
    await db.delete(auditLog).where(eq(auditLog.id, id));
    throw e;
  }
};

export const restoreFromTrash = async (userId: number, id: number): Promise<string> => {
  const row = await getActiveTrashRow(id);
  const parentRel = row.path.split("/").slice(0, -1).join("/");
  const parentAbs = resolveInDir(ROOT_DIR, parentRel);
  await mkdir(parentAbs, { recursive: true });

  const name = await uniqueName(parentAbs, basename(row.path));
  await rename(trashPathOf(row), join(parentAbs, name));
  await db.update(auditLog).set({ undoneAt: nowS(), undoneBy: userId }).where(eq(auditLog.id, id));
  return parentRel ? `${parentRel}/${name}` : name;
};

const purge = async (userId: number, row: TTrashRow): Promise<void> => {
  await rm(trashPathOf(row), { recursive: true, force: true });
  await db.update(auditLog).set({ purgedAt: nowS(), purgedBy: userId }).where(eq(auditLog.id, row.id));
};

export const purgeTrashEntry = async (userId: number, id: number): Promise<void> => purge(userId, await getActiveTrashRow(id));

export const purgeAllTrash = async (userId: number): Promise<number> => {
  const rows = await listActiveTrash();
  for (const row of rows) await purge(userId, row);
  return rows.length;
};
