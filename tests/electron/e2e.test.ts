// End-to-end: the Electron main-process code (IPC validation + RuntimeClient)
// against the real `ebi bridge` and real containers. Skipped unless
// EBI_BIN (path of the ebi binary) and EBI_ROOTFS (a busybox rootfs) are set.
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { registerIpc, type IpcLike } from "../../electron/ipc";
import { RuntimeClient } from "../../electron/runtime-client";
import { DEFAULT_SETTINGS } from "../../electron/settings";

const bin = process.env.EBI_BIN;
const rootfs = process.env.EBI_ROOTFS;
const run = bin && rootfs ? describe : describe.skip;

run("EBI Desktop main process against the real runtime", () => {
  const base = mkdtempSync(join(tmpdir(), "ebi-e2e-"));
  chmodSync(base, 0o777);
  const asUser = process.getuid && process.getuid() === 0 ? { uid: 1000, gid: 1000 } : {};
  if (asUser.uid) require("node:fs").chownSync(base, 1000, 1000);
  const client = new RuntimeClient({
    getTransport: () => ({ command: bin!, args: ["bridge", "--socket", join(base, "run", "api.sock"), "--data-dir", join(base, "data")], ...asUser }),
  });
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => Promise<any>>();
  const ipcMain: IpcLike = { handle: (c, l) => void handlers.set(c, l as never) };
  registerIpc({ ipcMain, client, getSettings: () => DEFAULT_SETTINGS, setSettings: (s) => s, listDistros: async () => [], isTrusted: () => true });
  const call = async (ch: string, ...a: unknown[]) => {
    const r = await handlers.get(ch)!({}, ...a);
    if (!r.ok) throw Object.assign(new Error(r.error.message), { code: r.error.code });
    return r.data;
  };

  afterAll(async () => {
    try {
      for (const c of await call("ebi:listContainers")) await call("ebi:deleteContainer", c.id, true);
      const info = await call("ebi:runtimeInfo");
      process.kill(info.pid, "SIGTERM");
    } catch {
      /* best effort */
    }
    client.close();
    await new Promise((r) => setTimeout(r, 300));
    rmSync(base, { recursive: true, force: true });
  });

  it("connects through the bridge and reports runtime information", async () => {
    const info = await call("ebi:runtimeInfo");
    expect(info.protocol).toBe(1);
    expect(client.status.state).toBe("connected");
    const f = await call("ebi:runtimeFeatures");
    expect(f.features.length).toBeGreaterThan(8);
    expect(f.features.find((x: any) => x.name === "user_namespace").state).toBe("supported");
  });

  it("creates, starts, observes and removes a real container", async () => {
    const created = await call("ebi:createContainer", {
      name: "desk", rootfs, command: ["sh", "-c", "echo from-container; echo oops >&2; sleep 60"], network: "none",
    });
    expect(created.status).toBe("created");
    const started = await call("ebi:startContainer", "desk");
    expect(started.status).toBe("running");

    let logs: any;
    for (let i = 0; i < 50; i++) {
      logs = await call("ebi:containerLogs", { id: "desk" });
      if (logs.entries.some((e: any) => e.message === "oops")) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(logs.entries.map((e: any) => `${e.stream}:${e.message}`)).toEqual(expect.arrayContaining(["out:from-container", "err:oops"]));

    const detail = await call("ebi:inspectContainer", "desk");
    expect(detail.processes.length).toBeGreaterThan(1);
    expect(detail.filesystem.rootfs).toBe(rootfs);
    expect(detail.network.mode).toBe("none");

    const stats = await call("ebi:containerStats", "desk");
    expect(typeof stats.available).toBe("boolean");
    if (!stats.available) expect(stats.reason).toBeTruthy(); // unavailable statistics always explain themselves

    const stopped = await call("ebi:stopContainer", "desk", 5);
    expect(stopped.status).toBe("exited");
    expect(stopped.exit_code).toBe(143);
    await call("ebi:deleteContainer", "desk");
    expect(await call("ebi:listContainers")).toEqual([]);
  });

  it("returns the runtime's validation errors with their codes", async () => {
    await expect(call("ebi:createContainer", { rootfs: "/", command: ["x"] })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(call("ebi:startContainer", "ghost")).rejects.toMatchObject({ code: "not_found" });
    await expect(call("ebi:startContainer", "../../x")).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("recovers when the API server restarts", async () => {
    const before = (await call("ebi:runtimeInfo")).pid;
    process.kill(before, "SIGTERM");
    await new Promise((r) => setTimeout(r, 600));
    let after = before;
    for (let i = 0; i < 20 && after === before; i++) {
      try {
        after = (await call("ebi:runtimeInfo")).pid;
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    expect(after).not.toBe(before);
  });
});
