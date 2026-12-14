import type { APIRoute } from "astro";
import { stat } from "node:fs/promises";
import { InvalidPathError, resolveInDir, rootDirFor } from "../../lib/media";
import { classifyMedia, iconFor } from "../../lib/mediaKind";
import { buildThumb, derivativeCacheHeaders } from "../../lib/thumbGen";

// Response.redirect() marks its headers immutable, which throws once the auth middleware
// appends its session cookie - build an ordinary mutable response instead. the location stays
// root-relative: behind `tailscale serve` the request url is http://127.0.0.1:8888, so an
// absolute one would send remote browsers to their own loopback
const iconRedirect = (relPath: string, headers?: Record<string, string>): Response =>
  new Response(null, { status: 302, headers: { ...headers, location: iconFor(relPath) } });

export const GET: APIRoute = async ({ url, request, locals }) => {
  const relPath = url.searchParams.get("path");
  if (!relPath) return new Response(null, { status: 400 });

  const kind = classifyMedia(relPath);
  if (kind === "unknown" || kind === "code") return iconRedirect(relPath);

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
    buffer = await buildThumb(sourcePath, kind);
  } catch (e) {
    console.warn(`thumbnail generation failed for ${sourcePath}:`, e);
    return iconRedirect(relPath, cacheHeaders);
  }

  return new Response(new Uint8Array(buffer), { headers: { ...cacheHeaders, "content-type": "image/webp" } });
};
