export const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export const errorMessage = async (res: Response, fallback: string): Promise<string> =>
  ((await res.json().catch(() => ({}))) as { error?: string }).error ?? fallback;

export const requireAdmin = (locals: App.Locals): Response | null =>
  locals.user?.role === "admin" ? null : json(403, { error: "admin only" });
