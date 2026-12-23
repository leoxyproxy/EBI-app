import type { ConnectionStatus, Settings } from "../shared/types";
import type { Reply } from "../shared/channels";
import { RuntimeClient, RuntimeError } from "./runtime-client";
import { sanitizeSettings } from "./settings";
import { createRequest, logsParams, ref, timeoutSeconds } from "./validate";

/** The slice of Electron's ipcMain this module needs (so tests can fake it). */
export interface IpcLike {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
}

export interface IpcDeps {
  ipcMain: IpcLike;
  client: RuntimeClient;
  getSettings(): Settings;
  setSettings(s: Settings): Settings;
  listDistros(): Promise<string[]>;
  /** Only the app's own page may call: checked on every message. */
  isTrusted(event: unknown): boolean;
}

function toReply(e: unknown): Reply<never> {
  if (e instanceof RuntimeError) return { ok: false, error: { code: e.code, message: e.message } };
  if (e instanceof TypeError) return { ok: false, error: { code: "invalid_argument", message: e.message } };
  return { ok: false, error: { code: "internal", message: (e as Error)?.message ?? String(e) } };
}

/**
 * Register the allowlisted IPC handlers. Every argument is validated here,
 * independently of the renderer and of the Go server (which validates again).
 */
export function registerIpc(d: IpcDeps): void {
  const on = (channel: string, fn: (...args: unknown[]) => Promise<unknown> | unknown) =>
    d.ipcMain.handle(channel, async (event, ...args) => {
      try {
        if (!d.isTrusted(event)) throw new RuntimeError("forbidden", "request from an untrusted page");
        return { ok: true, data: await fn(...args) } satisfies Reply<unknown>;
      } catch (e) {
        return toReply(e);
      }
    });
  const c = d.client;

  on("ebi:runtimeInfo", () => c.call("runtime.info"));
  on("ebi:runtimeFeatures", () => c.call("runtime.features", undefined, 60000));
  on("ebi:listContainers", () => c.call("containers.list"));
  on("ebi:createContainer", (req) => c.call("containers.create", createRequest(req)));
  on("ebi:startContainer", (id) => c.call("containers.start", { id: ref(id) }, 90000));
  on("ebi:stopContainer", (id, t) => c.call("containers.stop", { id: ref(id), timeout_seconds: timeoutSeconds(t) ?? 10 }, 180000));
  on("ebi:deleteContainer", async (id, force) => {
    await c.call("containers.delete", { id: ref(id), force: force === true });
  });
  on("ebi:inspectContainer", (id) => c.call("containers.inspect", { id: ref(id) }));
  on("ebi:containerLogs", (p) => c.call("containers.logs", logsParams(p)));
  on("ebi:containerStats", (id) => c.call("containers.stats", { id: ref(id) }));
  on("ebi:getSettings", () => d.getSettings());
  on("ebi:saveSettings", (s) => {
    const saved = d.setSettings(sanitizeSettings(s));
    c.close(); // the next call reconnects with the new transport
    c.resetBackoff();
    return saved;
  });
  on("ebi:listDistros", () => d.listDistros());
  on("ebi:connection", () => c.status satisfies ConnectionStatus);
  on("ebi:testConnection", async () => {
    c.close();
    c.resetBackoff();
    try {
      await c.connect();
    } catch {
      /* the failure is in c.status */
    }
    return c.status;
  });
}
