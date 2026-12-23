import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHANNELS, CONNECTION_EVENT } from "../../shared/channels";

const exposed: Record<string, Record<string, (...a: any[]) => any>> = {};
const invoke = vi.fn();
const on = vi.fn();
const removeListener = vi.fn();

vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld: (k: string, v: any) => void (exposed[k] = v) },
  ipcRenderer: { invoke: (...a: unknown[]) => invoke(...a), on: (...a: unknown[]) => on(...a), removeListener: (...a: unknown[]) => removeListener(...a) },
}));

const EXPECTED = [
  "runtimeInfo", "runtimeFeatures", "listContainers", "createContainer", "startContainer", "stopContainer", "deleteContainer",
  "inspectContainer", "containerLogs", "containerStats", "getSettings", "saveSettings", "listDistros", "connection", "testConnection", "onConnection",
];

describe("preload", () => {
  beforeEach(async () => {
    invoke.mockReset();
    on.mockReset();
    removeListener.mockReset();
    vi.resetModules();
    await import("../../electron/preload");
  });

  it("exposes exactly the allowlisted functions under window.ebi and nothing else", () => {
    expect(Object.keys(exposed)).toEqual(["ebi"]);
    expect(Object.keys(exposed.ebi).sort()).toEqual([...EXPECTED].sort());
    for (const v of Object.values(exposed.ebi)) expect(typeof v).toBe("function");
  });

  it("uses the same channels as the main process, no more and no fewer", async () => {
    invoke.mockResolvedValue({ ok: true, data: null });
    const api = exposed.ebi;
    for (const name of EXPECTED.filter((n) => n !== "onConnection")) await api[name]("web", 1);
    const used = new Set(invoke.mock.calls.map((c) => c[0]));
    expect([...used].sort()).toEqual([...CHANNELS].sort());
  });

  it("unwraps replies and turns errors into Errors that carry a code", async () => {
    invoke.mockResolvedValueOnce({ ok: true, data: [1, 2] });
    expect(await exposed.ebi.listContainers()).toEqual([1, 2]);
    invoke.mockResolvedValueOnce({ ok: false, error: { code: "conflict", message: "busy" } });
    await expect(exposed.ebi.startContainer("x")).rejects.toMatchObject({ message: "busy", code: "conflict" });
  });

  it("subscribes to connection events without leaking the IPC event object", () => {
    const cb = vi.fn();
    const off = exposed.ebi.onConnection(cb);
    expect(on.mock.calls[0][0]).toBe(CONNECTION_EVENT);
    on.mock.calls[0][1]({ sender: "secret" }, { state: "connected" });
    expect(cb).toHaveBeenCalledWith({ state: "connected" });
    off();
    expect(removeListener).toHaveBeenCalledWith(CONNECTION_EVENT, on.mock.calls[0][1]);
    expect(() => exposed.ebi.onConnection("nope")).toThrow(TypeError);
  });
});
