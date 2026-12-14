import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const EXPECTED_FAILURES = new Set([
  "concurrent same-name uploads keep every file",
  "pages load only existing same-origin assets"
]);

const freePort = () =>
  new Promise(done => {
    const srv = createServer().listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => done(port));
    });
  });

const tmp = await mkdtemp(join(tmpdir(), "bowser-smoke-"));
await mkdir(join(tmp, "files"));
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
let serverLog = "";
const server = spawn(process.execPath, ["dist/server/entry.mjs"], {
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    ROOT_DIR: join(tmp, "files"),
    THUMBS_DIR: join(tmp, "thumbs"),
    DB_PATH: join(tmp, "db", "app.db")
  },
  stdio: ["ignore", "pipe", "pipe"]
});
server.stdout.on("data", d => (serverLog += d));
server.stderr.on("data", d => (serverLog += d));
process.on("exit", () => server.kill());

const client = () => {
  let cookie = "";
  const auth = () => (cookie ? { cookie } : {});
  const req = async (method, path, body, headers = {}) => {
    headers = { ...headers, ...auth() };
    if (body !== undefined && typeof body !== "string") {
      headers = { ...headers, "content-type": "application/json" };
      body = JSON.stringify(body);
    }
    const res = await fetch(base + path, { method, headers, body, redirect: "manual" });
    const set = res.headers.getSetCookie().find(c => c.startsWith("session="));
    if (set) cookie = set.split(";")[0];
    return res;
  };
  const json = async (...args) => (await req(...args)).json();
  return { req, json, headers: auth, signedIn: () => /^session=./.test(cookie) };
};

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
  }
};
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const status = async (res, want) => {
  const r = await res;
  expect(r.status === want, `${r.url} -> ${r.status}, expected ${want}`);
  return r;
};
const text = async res => (await res).text();
const q = encodeURIComponent;

for (
  let i = 0;
  !(await fetch(base + "/login", { redirect: "manual" }).then(
    () => true,
    () => false
  ));
  i++
) {
  if (i > 100 || server.exitCode !== null) {
    console.error(`server did not start:\n${serverLog}`);
    process.exit(1);
  }
  await new Promise(r => setTimeout(r, 100));
}

const admin = client();
const viewer = client();
const anon = client();

await check("setup creates the admin and signs in", async () => {
  await status(anon.req("GET", "/api/list"), 401);
  expect((await text(status(anon.req("GET", "/login"), 200))).includes('id="confirm"'), "no create-admin form");
  expect((await status(anon.req("GET", "/setup"), 302)).headers.get("location") === "/login", "/setup not redirected");
  await status(admin.req("POST", "/api/auth/setup", { username: "admin", password: "password123" }), 200);
  expect(admin.signedIn(), "no session cookie");
  await status(anon.req("POST", "/api/auth/setup", { username: "again", password: "password123" }), 403);
  const res = await status(admin.req("GET", "/api/list"), 200);
  expect(!res.headers.has("set-cookie"), "session cookie re-sent on an ordinary request");
  const list = await res.json();
  expect(list.dirs.length === 0 && list.files.length === 0, "root is not empty");
});

await check("create folder", async () => {
  await status(admin.req("POST", "/api/folder", { path: "docs" }), 201);
  await status(admin.req("POST", "/api/folder", { path: "docs" }), 409);
  await status(admin.req("POST", "/api/folder", { path: "archive" }), 201);
  expect((await admin.json("GET", "/api/list")).dirs.join() === "archive,docs", "folders not listed");
});

await check("upload, download and range", async () => {
  expect((await admin.json("PUT", "/api/upload?path=docs/a.txt", "hello world")).name === "a.txt", "first name");
  const second = await admin.json("PUT", "/api/upload?path=docs/a.txt", "second");
  expect(second.name === "a (2).txt", `second upload named ${second.name}`);
  expect((await text(admin.req("GET", "/api/file?path=docs/a.txt"))) === "hello world", "wrong content");
  const ranged = await status(admin.req("GET", "/api/file?path=docs/a.txt", undefined, { range: "bytes=6-" }), 206);
  expect((await ranged.text()) === "world", "wrong range");
  await status(admin.req("PUT", "/api/upload?path=../escape.txt", "x"), 400);
  await status(admin.req("GET", "/api/file?path=docs/../../etc/passwd"), 400);
});

await check("concurrent same-name uploads keep every file", async () => {
  for (let round = 0; round < 5; round++) {
    const dir = `race${round}`;
    let release;
    const gate = new Promise(r => (release = r));
    const stalled = n =>
      new ReadableStream({
        async start(c) {
          c.enqueue(new Uint8Array(1024).fill(n));
          await gate;
          c.enqueue(new Uint8Array(64 * 1024).fill(n));
          c.close();
        }
      });
    const uploads = [1, 2, 3, 4, 5, 6].map(n =>
      fetch(`${base}/api/upload?path=${dir}/same.bin`, {
        method: "PUT",
        headers: admin.headers(),
        body: stalled(n),
        duplex: "half"
      })
    );
    setTimeout(release, 200);
    const names = await Promise.all(uploads.map(async r => (await (await r).json()).name));
    expect(new Set(names).size === uploads.length, `server returned names ${names.join(", ")}`);
    const { files } = await admin.json("GET", `/api/list?path=${dir}`);
    expect(files.length === uploads.length, `${files.length} files on disk for ${uploads.length} uploads`);
    const firstBytes = await Promise.all(
      files.map(async f => (await (await admin.req("GET", `/api/file?path=${dir}/${q(f.name)}`)).bytes())[0])
    );
    expect(new Set(firstBytes).size === uploads.length, `file contents start with ${firstBytes.join(", ")}`);
  }
});

await check("rename and move", async () => {
  await status(admin.req("PATCH", "/api/entry", { path: "docs/a.txt", to: "docs/b.txt" }), 200);
  await status(admin.req("GET", "/api/file?path=docs/a.txt"), 404);
  await status(admin.req("PATCH", "/api/entry", { path: "docs/b.txt", to: "docs/a (2).txt" }), 409);
  await status(admin.req("PATCH", "/api/entry", { path: "docs/b.txt", to: "archive/b.txt" }), 200);
  expect((await text(admin.req("GET", "/api/file?path=archive/b.txt"))) === "hello world", "moved content");
  await status(admin.req("PATCH", "/api/entry", { path: "archive", to: "archive/inside" }), 400);
});

await check("delete, restore and purge", async () => {
  const trashed = async () => (await admin.json("GET", "/api/trash")).items;
  await status(admin.req("DELETE", "/api/entry?path=archive/b.txt"), 200);
  expect((await admin.json("GET", "/api/list?path=archive")).files.length === 0, "deleted file still listed");
  let [item] = await trashed();
  expect(item?.path === "archive/b.txt", "deleted file not in trash");
  await status(admin.req("PATCH", "/api/trash", { id: item.id }), 200);
  expect((await text(admin.req("GET", "/api/file?path=archive/b.txt"))) === "hello world", "restored content");
  expect((await trashed()).length === 0, "trash not empty after restore");
  await status(admin.req("DELETE", "/api/entry?path=archive/b.txt"), 200);
  [item] = await trashed();
  await status(admin.req("DELETE", `/api/trash?id=${item.id}`), 200);
  expect((await trashed()).length === 0, "trash not empty after purge");
  await status(admin.req("PATCH", "/api/trash", { id: item.id }), 409);
});

await check("share links", async () => {
  const { share } = await admin.json("POST", "/api/shares", { path: "docs", durationSeconds: 3600 });
  const t = q(share.token);
  expect(
    (await admin.json("GET", "/api/shares")).shares.some(s => s.token === share.token),
    "share not listed"
  );
  const listing = await (await status(anon.req("GET", `/api/share-list?token=${t}`), 200)).json();
  expect(
    listing.files.some(f => f.name === "a (2).txt"),
    "shared folder listing"
  );
  expect(
    (await text(anon.req("GET", `/api/share-file?token=${t}&path=${q("a (2).txt")}`))) === "second",
    "shared file"
  );
  await status(anon.req("GET", `/api/share-file?token=${t}&path=../archive/x`), 400);
  await status(anon.req("GET", "/api/share-list?token=nope"), 404);
  await status(admin.req("DELETE", `/api/shares?token=${t}`), 200);
  await status(anon.req("GET", `/api/share-list?token=${t}`), 404);
});

await check("readonly user cannot write", async () => {
  await status(admin.req("POST", "/api/users", { username: "viewer", password: "password123", role: "readonly" }), 200);
  await status(viewer.req("POST", "/api/auth/login", { username: "viewer", password: "wrong-password" }), 401);
  await status(viewer.req("POST", "/api/auth/login", { username: "viewer", password: "password123" }), 200);
  expect(
    (await viewer.json("GET", "/api/list?path=docs")).files.some(f => f.name === "a (2).txt"),
    "viewer cannot list"
  );
  await status(viewer.req("POST", "/api/folder", { path: "nope" }), 403);
  await status(viewer.req("PUT", "/api/upload?path=nope.txt", "x"), 403);
  await status(viewer.req("PATCH", "/api/entry", { path: "docs/a (2).txt", to: "docs/c.txt" }), 403);
  await status(viewer.req("DELETE", "/api/entry?path=docs"), 403);
  await status(viewer.req("POST", "/api/shares", { path: "docs", durationSeconds: 3600 }), 403);
  await status(viewer.req("GET", "/api/users"), 403);
  await status(viewer.req("DELETE", "/api/trash?all=1"), 403);
});

await check("pages load only existing same-origin assets", async () => {
  const { share } = await admin.json("POST", "/api/shares", { path: "docs", durationSeconds: 3600 });
  const pages = [
    [viewer, "/"],
    [anon, "/login"],
    [anon, `/share?token=${q(share.token)}`]
  ];
  const bad = [];
  for (const [who, page] of pages) {
    const html = await text(status(who.req("GET", page), 200));
    for (const [, ref] of html.matchAll(/<(?:link|script|img)\b[^>]*?\b(?:href|src)="([^"]+)"/g)) {
      const url = new URL(ref.replaceAll("&amp;", "&"), base + page);
      if (url.origin !== base) bad.push(`${page}: third-party ${url.origin}`);
      else if ((await who.req("GET", url.pathname + url.search)).status !== 200)
        bad.push(`${page}: ${url.pathname} missing`);
    }
  }
  expect(bad.length === 0, [...new Set(bad)].join("; "));
});

await check("logout ends the session", async () => {
  await status(admin.req("POST", "/api/auth/logout"), 204);
  await status(admin.req("GET", "/api/list"), 401);
  await status(anon.req("GET", "/api/file?path=docs/a.txt"), 401);
  await status(anon.req("GET", "/"), 302);
});

if (server.exitCode === null) await new Promise(r => server.once("exit", r).kill());
await rm(tmp, { recursive: true, force: true }).catch(() => {});

let failed = 0;
for (const { name, ok, error } of results) {
  const expected = EXPECTED_FAILURES.has(name);
  const label = ok ? (expected ? "XPASS" : "ok") : expected ? "XFAIL" : "FAIL";
  if (!ok && !expected) failed++;
  console.log(`${label.padEnd(5)} ${name}${error ? ` - ${error}` : ""}`);
  if (ok && expected) console.log("      passes now: remove it from EXPECTED_FAILURES in scripts/smoke.mjs");
}
if (failed) console.log(`\nserver output:\n${serverLog}`);
process.exit(failed ? 1 : 0);
