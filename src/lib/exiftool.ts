import { spawn, type ChildProcess } from "node:child_process";
import { runCapture } from "./exec";

const POOL_SIZE = 3;

const IDLE_MS = 60_000;

type TJob = {
  args: string[];
  resolve: (buf: Buffer) => void;
  reject: (err: Error) => void;
};

class Worker {
  busy = false;

  private proc: ChildProcess | null = null;
  private chunks: Buffer[] = [];
  private tail = Buffer.alloc(0);
  private stderr = "";
  private marker = Buffer.alloc(0);
  private job: TJob | null = null;
  private onDone: (() => void) | null = null;
  private idleTimer: NodeJS.Timeout | null = null;

  run(job: TJob, seq: number, onDone: () => void): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.busy = true;
    this.job = job;
    this.onDone = onDone;
    this.chunks = [];
    this.tail = Buffer.alloc(0);
    this.stderr = "";
    this.marker = Buffer.from(`{ready${seq}}`);

    const proc = this.ensureProc();
    proc.stdin!.write(job.args.map(arg => arg + "\n").join("") + `-execute${seq}\n`);
  }

  kill(): void {
    this.proc?.kill();
  }

  private ensureProc(): ChildProcess {
    if (this.proc && this.proc.exitCode === null && !this.proc.killed) return this.proc;

    const proc = spawn("exiftool", ["-stay_open", "True", "-@", "-"], { stdio: ["pipe", "pipe", "pipe"] });
    // if the spawn itself fails the 'error' handler below rejects the job - swallow the
    // EPIPE the already-issued stdin write would otherwise crash the process with
    proc.stdin!.on("error", () => {});
    proc.stdout!.on("data", (chunk: Buffer) => this.onData(chunk));
    proc.stderr!.on("data", (chunk: Buffer) => (this.stderr += chunk));
    proc.on("error", err => this.finish(null, err));
    proc.on("close", () => {
      if (this.proc !== proc) return;
      this.proc = null;
      this.finish(null, new Error("exiftool exited unexpectedly"));
    });
    this.proc = proc;
    return proc;
  }

  private onData(chunk: Buffer): void {
    if (!this.job) return;
    this.chunks.push(chunk);
    this.tail = Buffer.concat([this.tail, chunk]).subarray(-(this.marker.length + 8));
    if (!this.tail.includes(this.marker)) return;

    const full = Buffer.concat(this.chunks);
    this.finish(full.subarray(0, full.lastIndexOf(this.marker)), null);
  }

  private finish(payload: Buffer | null, err: Error | null): void {
    const { job, onDone } = this;
    this.job = null;
    this.onDone = null;
    this.busy = false;
    this.chunks = [];
    if (!job) return;

    this.idleTimer = setTimeout(() => this.kill(), IDLE_MS).unref();

    // a missing tag yields empty output with no error - that emptiness is meaningful to
    // callers (extractRawPreview's tag fallback), so only surface stderr alongside it
    if (payload && payload.length === 0 && this.stderr.trim())
      console.warn(`exiftool: ${this.stderr.trim()} (${job.args.join(" ")})`);

    if (err || !payload) job.reject(err ?? new Error("exiftool failed"));
    else job.resolve(payload);
    onDone?.();
  }
}

const pool = {
  workers: Array.from({ length: POOL_SIZE }, () => new Worker()),
  queue: [] as TJob[],
  seq: 0
};

process.once("exit", () => pool.workers.forEach(w => w.kill()));

const pump = (): void => {
  while (pool.queue.length > 0) {
    const worker = pool.workers.find(w => !w.busy);
    if (!worker) return;
    worker.run(pool.queue.shift()!, ++pool.seq, pump);
  }
};

// The argfile protocol is line-based, so args containing newlines (legal in filenames,
// if unhinged) fall back to a one-shot spawn
export const exiftoolCapture = (args: string[]): Promise<Buffer> => {
  if (args.some(arg => arg.includes("\n") || arg.includes("\r"))) return runCapture("exiftool", args);
  return new Promise((resolve, reject) => {
    pool.queue.push({ args, resolve, reject });
    pump();
  });
};
