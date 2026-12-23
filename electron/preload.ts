// Preload script: the only bridge between the page and the main process.
// It is sandboxed, so it may not import local files: the channel list is
// repeated here and a unit test keeps it equal to shared/channels.ts.
import { contextBridge, ipcRenderer } from "electron";

const CONNECTION_EVENT = "ebi:connectionChanged";

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const reply = (await ipcRenderer.invoke(channel, ...args)) as { ok: boolean; data?: unknown; error?: { code: string; message: string } };
  if (reply.ok) return reply.data;
  const err = new Error(reply.error?.message ?? "request failed") as Error & { code?: string };
  err.code = reply.error?.code ?? "internal";
  throw err;
}

// Exactly these functions are exposed; no ipcRenderer, no generic invoke.
const api = {
  runtimeInfo: () => invoke("ebi:runtimeInfo"),
  runtimeFeatures: () => invoke("ebi:runtimeFeatures"),
  listContainers: () => invoke("ebi:listContainers"),
  createContainer: (req: unknown) => invoke("ebi:createContainer", req),
  startContainer: (id: string) => invoke("ebi:startContainer", id),
  stopContainer: (id: string, timeoutSeconds?: number) => invoke("ebi:stopContainer", id, timeoutSeconds),
  deleteContainer: (id: string, force?: boolean) => invoke("ebi:deleteContainer", id, force),
  inspectContainer: (id: string) => invoke("ebi:inspectContainer", id),
  containerLogs: (p: unknown) => invoke("ebi:containerLogs", p),
  containerStats: (id: string) => invoke("ebi:containerStats", id),
  getSettings: () => invoke("ebi:getSettings"),
  saveSettings: (s: unknown) => invoke("ebi:saveSettings", s),
  listDistros: () => invoke("ebi:listDistros"),
  connection: () => invoke("ebi:connection"),
  testConnection: () => invoke("ebi:testConnection"),
  onConnection: (cb: (s: unknown) => void) => {
    if (typeof cb !== "function") throw new TypeError("callback must be a function");
    const listener = (_event: unknown, s: unknown) => cb(s);
    ipcRenderer.on(CONNECTION_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(CONNECTION_EVENT, listener);
    };
  },
};

contextBridge.exposeInMainWorld("ebi", api);
