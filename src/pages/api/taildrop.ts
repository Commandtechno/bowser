import type { APIRoute } from "astro";
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { basename } from "node:path";
import { json } from "../../lib/http";
import { InvalidPathError, resolveInDir, rootDirFor } from "../../lib/media";
import { canWrite } from "../../lib/roles";
import { listTaildropTargets } from "../../lib/taildrop";

// the devices on the server's tailnet that can receive a file via taildrop
export const GET: APIRoute = async ({ locals }) => {
  if (!canWrite(locals.user!)) return json(403, { error: "read-only account" });
  return json(200, { targets: await listTaildropTargets() });
};

// sends one file to a tailnet device, streaming back one {sent, size} json line per tick and
// ending with either {done: true} or {error}
export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user!;
  if (!canWrite(user)) return json(403, { error: "read-only account" });

  const body: unknown = await request.json().catch(() => undefined);
  const { path, target } = (body ?? {}) as { path?: unknown; target?: unknown };
  if (typeof path !== "string" || typeof target !== "string") return json(400, { error: "path and target are required" });

  // only ever hand the cli an ip it listed itself, never raw request input
  if (!(await listTaildropTargets()).some(t => t.ip === target)) return json(400, { error: "unknown device" });

  let filePath: string;
  try {
    filePath = resolveInDir(rootDirFor(user), path);
  } catch (e) {
    if (e instanceof InvalidPathError) return json(400, { error: "invalid path" });
    throw e;
  }
  const info = await stat(filePath).catch(() => null);
  if (!info?.isFile()) return json(404, { error: "file not found" });

  const size = info.size;
  const proc = spawn("tailscale", ["file", "cp", `--name=${basename(filePath)}`, "-", `${target}:`], {
    stdio: ["pipe", "ignore", "pipe"]
  });
  let stderr = "";
  proc.stderr.on("data", (chunk: Buffer) => (stderr += chunk));
  // the cli exiting early (device went away, cancelled) breaks the pipe - its exit code below reports why
  proc.stdin.on("error", () => {});

  // the cli reads stdin only as fast as it can send, so bytes read off disk track bytes sent
  let sent = 0;
  const file = createReadStream(filePath);
  file.on("data", chunk => (sent += chunk.length));
  file.pipe(proc.stdin);

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval>;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (msg: object) => controller.enqueue(encoder.encode(JSON.stringify(msg) + "\n"));
      timer = setInterval(() => send({ sent, size }), 250);
      proc.on("close", code => {
        clearInterval(timer);
        if (proc.killed) return;
        send(code === 0 ? { sent: size, size, done: true } : { error: stderr.trim() || `tailscale exited with ${code}` });
        controller.close();
      });
    },
    // the browser went away mid-transfer
    cancel() {
      clearInterval(timer);
      file.destroy();
      proc.kill();
    }
  });

  return new Response(stream, { headers: { "content-type": "application/x-ndjson" } });
};
