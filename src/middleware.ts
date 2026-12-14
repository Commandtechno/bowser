import type { MiddlewareHandler } from "astro";
import { SESSION_COOKIE, setSessionCookie, validateSessionToken } from "./lib/auth";
import { json } from "./lib/http";
import { countUsers } from "./lib/users";

let hasUsers = false;

const SIGNED_OUT_ONLY_PAGES = new Set(["/login", "/setup"]);

const isStaticAssetPath = (path: string): boolean => /\.[a-zA-Z0-9]+$/.test(path);

const isDevInternal = (path: string): boolean =>
  import.meta.env.DEV && (path.startsWith("/@") || path.startsWith("/node_modules/") || path.startsWith("/.astro/"));

const isPublicSharePath = (path: string): boolean =>
  path === "/share" || path === "/api/share-list" || path === "/api/share-file";

export const onRequest: MiddlewareHandler = async (context, next) => {
  const { url, cookies, locals, redirect } = context;

  try {
    const path = url.pathname;

    if (isStaticAssetPath(path) || isDevInternal(path)) return await next();

    const token = cookies.get(SESSION_COOKIE)?.value;
    if (token) {
      const result = await validateSessionToken(token);
      if (result) {
        locals.user = result.user;
        locals.sessionToken = token;
        setSessionCookie(cookies, token);
      }
    }

    if (!hasUsers && !(hasUsers = (await countUsers()) > 0)) {
      if (path === "/setup" || path.startsWith("/api/auth/")) return await next();
      return redirect("/setup");
    }

    if (isPublicSharePath(path)) return await next();

    if (!locals.user) {
      if (SIGNED_OUT_ONLY_PAGES.has(path) && path !== "/setup") return await next();
      if (path.startsWith("/api/auth/")) return await next();
      if (path.startsWith("/api/")) return json(401, { error: "unauthorized" });
      return redirect("/login");
    }

    if (SIGNED_OUT_ONLY_PAGES.has(path)) return redirect("/");

    return await next();
  } catch (e) {
    console.error(`unhandled error on ${context.request.method} ${context.request.url}:`, e);
    return new Response(null, { status: 500 });
  }
};
