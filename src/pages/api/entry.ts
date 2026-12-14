import type { APIRoute } from "astro";
import { json } from "../../lib/http";
import { canWrite } from "../../lib/roles";
import { absToRootRel, EntryExistsError, InvalidPathError, moveEntry, resolveInDir, rootDirFor } from "../../lib/media";
import { softDelete } from "../../lib/trash";

export const DELETE: APIRoute = async ({ url, locals }) => {
  if (!canWrite(locals.user!)) return json(403, { error: "read-only account" });

  const path = url.searchParams.get("path");
  if (!path) return json(400, { error: "path is required" });

  try {
    const root = rootDirFor(locals.user);
    const rootRelPath = absToRootRel(resolveInDir(root, path));
    await softDelete(locals.user!.id, rootRelPath);
  } catch (e) {
    if (e instanceof InvalidPathError) return json(400, { error: e.message });
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return json(404, { error: "not found" });
    throw e;
  }

  return json(200, { ok: true });
};

export const PATCH: APIRoute = async ({ request, locals }) => {
  if (!canWrite(locals.user!)) return json(403, { error: "read-only account" });

  const body: unknown = await request.json().catch(() => undefined);
  if (body === undefined) return json(400, { error: "invalid request" });
  const { path, to } = (body ?? {}) as { path?: unknown; to?: unknown };
  if (typeof path !== "string" || !path) return json(400, { error: "path is required" });
  if (typeof to !== "string" || !to) return json(400, { error: "to is required" });

  try {
    await moveEntry(rootDirFor(locals.user), path, to);
  } catch (e) {
    if (e instanceof InvalidPathError) return json(400, { error: e.message });
    if (e instanceof EntryExistsError) return json(409, { error: e.message });
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return json(404, { error: "not found" });
    throw e;
  }

  return json(200, { ok: true });
};
