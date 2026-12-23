import { describe, expect, it, vi } from "vitest";
import { CHANNELS } from "../../shared/channels";
import { registerIpc, type IpcLike } from "../../electron/ipc";
import { RuntimeError, type RuntimeClient } from "../../electron/runtime-client";
import { DEFAULT_SETTINGS } from "../../electron/settings";

function setup(opts: { trusted?: boolean } = {}) {
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => Promise<any>>();
  const ipcMain: IpcLike = { handle: (c, l) => void handlers.set(c, l as never) };
  const client = {
    call: vi.fn(async (..._a: unknown[]) => ({ ok: "result" })),
    close: vi.fn(),
    resetBackoff: vi.fn(),
    connect: vi.fn(async () => ({})),
    status: { state: "connected" },
  };
  let stored = DEFAULT_SETTINGS;
  registerIpc({
    ipcMain,
    client: client as unknown as RuntimeClient,
    getSettings: () => stored,
    setSettings: (s) => (stored = s),
    listDistros: async () => ["Ubuntu"],
    isTrusted: () => opts.trusted ?? true,
  });
  const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!({}, ...a);
  return { handlers, client, call };
}

describe("IPC handlers", () => {
  it("register exactly the allowlisted channels", () => {
    const { handlers } = setup();
    expect([...handlers.keys()].sort()).toEqual([...CHANNELS].sort());
  });

  it("refuse every call from an untrusted page", async () => {
    const { call, client } = setup({ trusted: false });
    for (const ch of CHANNELS) expect(await call(ch, "web")).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(client.call).not.toHaveBeenCalled();
  });

  it("validate before anything reaches the runtime", async () => {
    const { call, client } = setup();
    expect(await call("ebi:startContainer", "../../etc")).toMatchObject({ ok: false, error: { code: "invalid_argument" } });
    expect(await call("ebi:createContainer", { rootfs: "/r", command: ["x"], evil: 1 })).toMatchObject({ ok: false, error: { code: "invalid_argument" } });
    expect(await call("ebi:containerLogs", { id: "web", tail: 1e9 })).toMatchObject({ ok: false });
    expect(await call("ebi:stopContainer", "web", -5)).toMatchObject({ ok: false });
    expect(await call("ebi:saveSettings", { distro: "x y" })).toMatchObject({ ok: false });
    expect(client.call).not.toHaveBeenCalled();
  });

  it("map to API methods with sanitized parameters", async () => {
    const { call, client } = setup();
    await call("ebi:listContainers");
    expect(client.call).toHaveBeenLastCalledWith("containers.list");
    await call("ebi:createContainer", { rootfs: "/r", command: ["sh"], name: "w" });
    expect(client.call).toHaveBeenLastCalledWith("containers.create", { rootfs: "/r", command: ["sh"], name: "w" });
    await call("ebi:startContainer", "web");
    expect(client.call).toHaveBeenLastCalledWith("containers.start", { id: "web" }, expect.any(Number));
    await call("ebi:stopContainer", "web");
    expect(client.call).toHaveBeenLastCalledWith("containers.stop", { id: "web", timeout_seconds: 10 }, expect.any(Number));
    await call("ebi:stopContainer", "web", 3);
    expect(client.call).toHaveBeenLastCalledWith("containers.stop", { id: "web", timeout_seconds: 3 }, expect.any(Number));
    expect(await call("ebi:deleteContainer", "web", true)).toEqual({ ok: true, data: undefined });
    expect(client.call).toHaveBeenLastCalledWith("containers.delete", { id: "web", force: true });
    await call("ebi:deleteContainer", "web", "yes");
    expect(client.call).toHaveBeenLastCalledWith("containers.delete", { id: "web", force: false });
    await call("ebi:containerLogs", { id: "web", offset: 5 });
    expect(client.call).toHaveBeenLastCalledWith("containers.logs", { id: "web", offset: 5, tail: undefined, limit: undefined });
    await call("ebi:containerStats", "web");
    expect(client.call).toHaveBeenLastCalledWith("containers.stats", { id: "web" });
    await call("ebi:inspectContainer", "web");
    expect(client.call).toHaveBeenLastCalledWith("containers.inspect", { id: "web" });
    await call("ebi:runtimeInfo");
    expect(client.call).toHaveBeenLastCalledWith("runtime.info");
  });

  it("return runtime errors with their code instead of throwing", async () => {
    const { call, client } = setup();
    client.call.mockRejectedValueOnce(new RuntimeError("not_found", "no container \"x\""));
    expect(await call("ebi:inspectContainer", "x")).toEqual({ ok: false, error: { code: "not_found", message: 'no container "x"' } });
    client.call.mockRejectedValueOnce(new Error("boom"));
    expect(await call("ebi:listContainers")).toEqual({ ok: false, error: { code: "internal", message: "boom" } });
  });

  it("saving settings persists them and reconnects with the new transport", async () => {
    const { call, client } = setup();
    const r = await call("ebi:saveSettings", { ...DEFAULT_SETTINGS, distro: "Debian" });
    expect(r).toMatchObject({ ok: true, data: { distro: "Debian" } });
    expect(client.close).toHaveBeenCalled();
    expect(client.resetBackoff).toHaveBeenCalled();
    expect(await call("ebi:getSettings")).toMatchObject({ ok: true, data: { distro: "Debian" } });
  });

  it("test connection reconnects and reports the status, failed or not", async () => {
    const { call, client } = setup();
    client.connect.mockRejectedValueOnce(new Error("nope"));
    client.status = { state: "disconnected", error: "nope" } as never;
    expect(await call("ebi:testConnection")).toMatchObject({ ok: true, data: { state: "disconnected", error: "nope" } });
    expect(client.close).toHaveBeenCalled();
  });
});
