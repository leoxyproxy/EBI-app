import { join } from "node:path";
import { describe, expect, it, afterEach } from "vitest";
import { RuntimeClient, RuntimeError } from "../../electron/runtime-client";

const script = join(__dirname, "fake-bridge.mjs");
const make = (mode: string, extra: Partial<ConstructorParameters<typeof RuntimeClient>[0]> = {}) =>
  new RuntimeClient({
    getTransport: () => ({ command: process.execPath, args: [script], env: { ...process.env, MODE: mode } }),
    retryBackoffMs: 0,
    ...extra,
  });

const clients: RuntimeClient[] = [];
const client = (mode: string, extra = {}) => {
  const c = make(mode, extra);
  clients.push(c);
  return c;
};
afterEach(() => {
  while (clients.length) clients.pop()!.close();
});

describe("RuntimeClient", () => {
  it("connects, reads the hello and answers calls", async () => {
    const c = client("normal");
    const events: string[] = [];
    c.on("status", (s) => events.push(s.state));
    expect(await c.call("echo", { a: 1 })).toEqual({ a: 1 });
    expect(c.status.state).toBe("connected");
    expect(c.status.hello?.version).toBe("fake");
    expect(events).toEqual(["connecting", "connected"]);
  });

  it("tolerates shell noise before the hello line", async () => {
    const c = client("noise");
    await expect(c.call("echo", "x")).resolves.toBe("x");
  });

  it("rejects a program that is not an EBI runtime", async () => {
    const c = client("badmagic");
    await expect(c.connect()).rejects.toMatchObject({ code: "handshake" });
    expect(c.status.state).toBe("disconnected");
    expect(c.status.error).toMatch(/not an EBI runtime/);
  });

  it("rejects an incompatible protocol version with a useful message", async () => {
    const c = client("badproto");
    await expect(c.connect()).rejects.toMatchObject({ code: "protocol", message: expect.stringContaining("protocol 99") });
  });

  it("gives up on endless non-JSON output", async () => {
    const c = client("garbage", { maxNoiseLines: 5 });
    await expect(c.connect()).rejects.toMatchObject({ code: "handshake" });
  });

  it("times out when no hello arrives", async () => {
    const c = client("silent", { handshakeTimeoutMs: 300 });
    await expect(c.connect()).rejects.toMatchObject({ code: "handshake_timeout" });
  });

  it("reports why the bridge exited, including its stderr", async () => {
    const c = client("stderr-exit");
    const err = await c.connect().catch((e) => e as RuntimeError);
    expect(err.code).toBe("closed");
    expect(err.message).toContain("no distribution");
  });

  it("reports a missing program", async () => {
    const c = new RuntimeClient({ getTransport: () => ({ command: "/nonexistent/ebi", args: [] }), retryBackoffMs: 0 });
    clients.push(c);
    await expect(c.connect()).rejects.toMatchObject({ code: "spawn" });
  });

  it("surfaces invalid transport settings as a config error", async () => {
    const c = new RuntimeClient({
      getTransport: () => {
        throw new TypeError("invalid WSL distribution name");
      },
    });
    clients.push(c);
    await expect(c.call("echo")).rejects.toMatchObject({ code: "config" });
  });

  it("turns server errors into RuntimeError with their code", async () => {
    const c = client("normal");
    await expect(c.call("fail")).rejects.toMatchObject({ name: "RuntimeError", code: "conflict", message: "nope" });
    await expect(c.call("nosuch")).rejects.toMatchObject({ code: "method_not_found" });
  });

  it("matches concurrent responses to their requests", async () => {
    const c = client("normal");
    const slow = c.call("slow");
    const fast = await c.call("echo", "fast");
    expect(fast).toBe("fast");
    expect(await slow).toBe("slow-done");
    const many = await Promise.all(Array.from({ length: 50 }, (_, i) => c.call("echo", i)));
    expect(many).toEqual(Array.from({ length: 50 }, (_, i) => i));
  });

  it("times out an unanswered request without breaking the connection", async () => {
    const c = client("normal");
    await expect(c.call("never", undefined, 150)).rejects.toMatchObject({ code: "timeout" });
    await expect(c.call("echo", 1)).resolves.toBe(1);
  });

  it("rejects pending calls when the bridge dies, then reconnects on the next call", async () => {
    const c = client("normal");
    await c.call("echo", 1);
    await expect(c.call("die")).rejects.toMatchObject({ code: "disconnected" });
    expect(c.status.state).toBe("disconnected");
    await expect(c.call("echo", 2)).resolves.toBe(2);
    expect(c.status.state).toBe("connected");
  });

  it("does not hammer a failing runtime: retries wait for the backoff", async () => {
    let spawns = 0;
    const c = new RuntimeClient({
      getTransport: () => {
        spawns++;
        return { command: "/nonexistent/ebi", args: [] };
      },
      retryBackoffMs: 60000,
    });
    clients.push(c);
    await c.connect().catch(() => undefined);
    await c.connect().catch(() => undefined);
    await c.connect().catch(() => undefined);
    expect(spawns).toBe(1);
    c.resetBackoff();
    await c.connect().catch(() => undefined);
    expect(spawns).toBe(2);
  });

  it("close() ends the session and fails what is pending", async () => {
    const c = client("normal");
    await c.call("echo", 1);
    const p = c.call("never");
    c.close();
    await expect(p).rejects.toMatchObject({ code: "disconnected" });
    expect(c.status.state).toBe("disconnected");
  });
});
