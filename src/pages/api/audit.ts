import type { APIRoute } from "astro";
import { listAuditLogRows, revertToPoint, scopeAuditRows } from "../../lib/auditLog";
import { json, requireAdmin } from "../../lib/http";

const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

export const GET: APIRoute = async ({ url, locals }) => {
  const beforeIdParam = url.searchParams.get("beforeId");
  const beforeId = beforeIdParam ? Number(beforeIdParam) : undefined;
  if (beforeIdParam && (!Number.isInteger(beforeId) || beforeId! <= 0)) return json(400, { error: "invalid beforeId" });

  const limitParam = url.searchParams.get("limit");
  const limit = limitParam ? Number(limitParam) : DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit <= 0 || limit > MAX_LIMIT) return json(400, { error: `limit must be 1-${MAX_LIMIT}` });

  const rows = await listAuditLogRows({ beforeId, limit: limit + 1 });
  const hasMore = rows.length > limit;
  const entries = scopeAuditRows(hasMore ? rows.slice(0, limit) : rows, locals.user!.homeDir);
  return json(200, { entries, hasMore });
};

export const POST: APIRoute = async ({ request, locals }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const body: unknown = await request.json().catch(() => undefined);
  if (body === undefined) return json(400, { error: "invalid request" });
  const { id } = (body ?? {}) as { id?: unknown };
  if (typeof id !== "number" || !Number.isInteger(id)) return json(400, { error: "id is required" });

  const result = await revertToPoint(locals.user!.id, id);
  return json(200, result);
};
