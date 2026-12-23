// The complete list of IPC channels between renderer and main. The preload
// script (which cannot import local files in a sandboxed renderer) keeps its
// own copy; a unit test fails if the two ever differ.
export const CHANNELS = [
  "ebi:runtimeInfo",
  "ebi:runtimeFeatures",
  "ebi:listContainers",
  "ebi:createContainer",
  "ebi:startContainer",
  "ebi:stopContainer",
  "ebi:deleteContainer",
  "ebi:inspectContainer",
  "ebi:containerLogs",
  "ebi:containerStats",
  "ebi:getSettings",
  "ebi:saveSettings",
  "ebi:listDistros",
  "ebi:connection",
  "ebi:testConnection",
] as const;

export type Channel = (typeof CHANNELS)[number];

// Main -> renderer push channel for connection changes.
export const CONNECTION_EVENT = "ebi:connectionChanged";

export type Reply<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
