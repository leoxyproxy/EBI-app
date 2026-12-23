import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import type { ConnectionStatus, Hello } from "../shared/types";
import type { Transport } from "./transport";

export const MAGIC = "ebi-api";
export const PROTOCOL = 1;

export class RuntimeError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = "RuntimeError";
  }
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

export interface ClientOptions {
  getTransport: () => Transport;
  handshakeTimeoutMs?: number;
  requestTimeoutMs?: number;
  /** After a failed connection attempt, wait this long before trying again. */
  retryBackoffMs?: number;
  /** Lines before the hello that are not JSON are tolerated (shell noise). */
  maxNoiseLines?: number;
}

/**
 * Speaks the EBI API (newline-delimited JSON) with the runtime through a bridge
 * process: `wsl.exe --exec ebi bridge` on Windows. Nothing listens on the
 * network; the pipe is private to this process.
 */
export class RuntimeClient extends EventEmitter {
  private child?: ChildProcessWithoutNullStreams;
  private pending = new Map<string, Pending>();
  private nextId = 0;
  private connecting?: Promise<Hello>;
  private lastFailure?: { at: number; error: Error };
  private stderrTail = "";
  status: ConnectionStatus = { state: "disconnected" };

  constructor(private opts: ClientOptions) {
    super();
  }

  private set(s: ConnectionStatus) {
    this.status = s;
    this.emit("status", s);
  }

  connect(): Promise<Hello> {
    if (this.status.state === "connected" && this.status.hello && this.child) return Promise.resolve(this.status.hello);
    if (this.connecting) return this.connecting;
    const backoff = this.opts.retryBackoffMs ?? 3000;
    if (this.lastFailure && Date.now() - this.lastFailure.at < backoff) return Promise.reject(this.lastFailure.error);
    this.connecting = this.doConnect().then(
      (h) => {
        this.connecting = undefined;
        this.lastFailure = undefined;
        return h;
      },
      (e: Error) => {
        this.connecting = undefined;
        this.lastFailure = { at: Date.now(), error: e };
        this.set({ state: "disconnected", error: e.message });
        throw e;
      },
    );
    return this.connecting;
  }

  /** Forget a recent failure so the next call retries at once (used by "Test connection"). */
  resetBackoff() {
    this.lastFailure = undefined;
  }

  private doConnect(): Promise<Hello> {
    this.set({ state: "connecting" });
    let t: Transport;
    try {
      t = this.opts.getTransport();
    } catch (e) {
      return Promise.reject(new RuntimeError("config", (e as Error).message));
    }
    return new Promise<Hello>((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams;
      try {
        child = spawn(t.command, t.args, { env: t.env ?? process.env, uid: t.uid, gid: t.gid, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
      } catch (e) {
        reject(new RuntimeError("spawn", `cannot start ${t.command}: ${(e as Error).message}`));
        return;
      }
      this.child = child;
      this.stderrTail = "";
      let settled = false;
      let helloSeen = false;
      let noise = 0;
      let buf = "";
      const timeout = this.opts.handshakeTimeoutMs ?? 15000;
      const timer = setTimeout(() => fail(new RuntimeError("handshake_timeout", `no hello from the runtime within ${timeout / 1000}s${this.tail()}`)), timeout);
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.child === child) this.child = undefined;
        child.kill();
        reject(err);
      };
      child.stderr.on("data", (c: Buffer) => {
        this.stderrTail = (this.stderrTail + c.toString("utf8")).slice(-2000);
      });
      child.on("error", (e) => fail(new RuntimeError("spawn", `cannot start ${t.command}: ${e.message}`)));
      child.stdout.on("data", (chunk: Buffer) => {
        buf += chunk.toString("utf8");
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).replace(/\r$/, "");
          buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          if (!helloSeen) {
            let h: Hello | undefined;
            try {
              h = JSON.parse(line) as Hello;
            } catch {
              if (++noise > (this.opts.maxNoiseLines ?? 20)) fail(new RuntimeError("handshake", `unexpected output instead of a hello line: ${line.slice(0, 100)}`));
              continue; // noise before the hello (for example a login banner)
            }
            if (h?.hello !== MAGIC) {
              fail(new RuntimeError("handshake", "the program that answered is not an EBI runtime"));
              return;
            }
            if (h.protocol !== PROTOCOL) {
              fail(new RuntimeError("protocol", `the runtime speaks protocol ${h.protocol}, this app speaks ${PROTOCOL}: update EBI Desktop or the ebi binary`));
              return;
            }
            helloSeen = true;
            settled = true;
            clearTimeout(timer);
            this.set({ state: "connected", hello: h });
            resolve(h);
            continue;
          }
          this.onLine(line);
        }
      });
      child.on("close", (code, signal) => {
        const reason = `the connection to the runtime closed (${signal ?? "exit " + code})${this.tail()}`;
        if (!settled) return fail(new RuntimeError("closed", reason));
        if (this.child === child) {
          this.child = undefined;
          this.failAll(new RuntimeError("disconnected", reason));
          this.set({ state: "disconnected", error: reason });
        }
      });
    });
  }

  private tail(): string {
    const t = this.stderrTail.trim();
    return t ? `: ${t.split("\n").slice(-3).join(" | ")}` : "";
  }

  private onLine(line: string) {
    let msg: { id?: unknown; result?: unknown; error?: { code: string; message: string } };
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    const key = JSON.stringify(msg.id);
    const p = this.pending.get(key);
    if (!p) return;
    this.pending.delete(key);
    clearTimeout(p.timer);
    if (msg.error) p.reject(new RuntimeError(msg.error.code, msg.error.message));
    else p.resolve(msg.result);
  }

  private failAll(e: Error) {
    for (const [k, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(e);
      this.pending.delete(k);
    }
  }

  async call<T>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    await this.connect();
    const child = this.child;
    if (!child || child.stdin.destroyed) throw new RuntimeError("disconnected", "not connected to the runtime");
    const id = ++this.nextId;
    const key = JSON.stringify(id);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(key);
        reject(new RuntimeError("timeout", `${method} timed out`));
      }, timeoutMs ?? this.opts.requestTimeoutMs ?? 120000);
      this.pending.set(key, { resolve: resolve as (v: unknown) => void, reject, timer });
      child.stdin.write(JSON.stringify({ id, method, params }) + "\n", (err) => {
        if (!err) return;
        const p = this.pending.get(key);
        if (p) {
          clearTimeout(p.timer);
          this.pending.delete(key);
          reject(new RuntimeError("disconnected", `write failed: ${err.message}`));
        }
      });
    });
  }

  /** Close the pipe: the bridge (and the wsl.exe process) exits. */
  close() {
    const c = this.child;
    this.child = undefined;
    this.failAll(new RuntimeError("disconnected", "connection closed"));
    if (c) {
      c.stdin.end();
      setTimeout(() => c.kill(), 1000).unref();
    }
    this.set({ state: "disconnected" });
  }
}
