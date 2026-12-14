import type { APIRoute } from "astro";
import { json } from "../../lib/http";
import { canWrite } from "../../lib/roles";
import { InvalidPathError, rootDirFor, writeUploadedFile } from "../../lib/media";

export const PUT: APIRoute = async ({ request, url, locals }) => {
  if (!canWrite(locals.user!)) return json(403, { error: "read-only account" });

  const path = url.searchParams.get("path");
  if (!path) return json(400, { error: "path is required" });
  if (!request.body) return json(400, { error: "missing body" });

  try {
    const { name } = await writeUploadedFile(rootDirFor(locals.user), path, request.body);
    return json(201, { ok: true, name });
  } catch (e) {
    if (e instanceof InvalidPathError) return json(400, { error: e.message });
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return json(404, { error: "parent folder not found" });
    throw e;
  }
};
