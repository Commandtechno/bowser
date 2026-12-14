import type { APIRoute } from "astro";
import { stat } from "node:fs/promises";
import { InvalidPathError, resolveInDir, rootDirFor } from "../../lib/media";
import { classifyMedia } from "../../lib/mediaKind";
import { buildRawPreview, derivativeCacheHeaders } from "../../lib/thumbGen";

export const GET: APIRoute = async ({ url, request, locals }) => {
  const relPath = url.searchParams.get("path");
  if (!relPath) return new Response(null, { status: 400 });

  if (classifyMedia(relPath) !== "raw") return new Response(null, { status: 400 });

  let sourcePath: string;
  try {
    sourcePath = resolveInDir(rootDirFor(locals.user), relPath);
  } catch (e) {
    if (e instanceof InvalidPathError) return new Response(null, { status: 400 });
    throw e;
  }

  let sourceStat;
  try {
    sourceStat = await stat(sourcePath);
  } catch {
    return new Response(null, { status: 404 });
  }

  const cacheHeaders = derivativeCacheHeaders(sourceStat);
  if (request.headers.get("if-none-match") === cacheHeaders.etag)
    return new Response(null, { status: 304, headers: cacheHeaders });

  let buffer: Buffer;
  try {
    buffer = await buildRawPreview(sourcePath);
  } catch (e) {
    console.warn(`raw preview generation failed for ${sourcePath}:`, e);
    return new Response(null, { status: 404, headers: cacheHeaders });
  }

  return new Response(new Uint8Array(buffer), { headers: { ...cacheHeaders, "content-type": "image/jpeg" } });
};
