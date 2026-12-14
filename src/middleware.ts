import type { MiddlewareHandler } from "astro";
import { SESSION_COOKIE, setSessionCookie, validateSessionToken } from "./lib/auth";
import { json } from "./lib/http";

const PUBLIC_PATHS = new Set([
  "/share",
  "/api/share-list",
  "/api/share-file",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/setup"
]);

export const onRequest: MiddlewareHandler = async (context, next) => {
  const { url, cookies, locals, redirect } = context;

  try {
    const path = url.pathname;

    const token = cookies.get(SESSION_COOKIE)?.value;
    const session = token ? await validateSessionToken(token) : null;
    if (token && session) {
      locals.user = session.user;
      locals.sessionToken = token;
      if (session.renewed) setSessionCookie(cookies, token);
    }

    if (path === "/setup") return redirect("/login");
    if (path === "/login") return locals.user ? redirect("/") : await next();
    if (locals.user || PUBLIC_PATHS.has(path)) return await next();
    if (path.startsWith("/api/")) return json(401, { error: "unauthorized" });
    return redirect("/login");
  } catch (e) {
    console.error(`unhandled error on ${context.request.method} ${context.request.url}:`, e);
    return new Response(null, { status: 500 });
  }
};
