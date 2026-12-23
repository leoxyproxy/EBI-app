import type {
  ConnectionStatus, ContainerDetail, ContainerInfo, CreateRequest, FeatureReport, LogPage, RuntimeInfo, Settings, StatsResult,
} from "./types";

/** The only surface the renderer gets (window.ebi). Everything goes through main. */
export interface EbiApi {
  runtimeInfo(): Promise<RuntimeInfo>;
  runtimeFeatures(): Promise<FeatureReport>;
  listContainers(): Promise<ContainerInfo[]>;
  createContainer(req: CreateRequest): Promise<ContainerInfo>;
  startContainer(id: string): Promise<ContainerInfo>;
  stopContainer(id: string, timeoutSeconds?: number): Promise<ContainerInfo>;
  deleteContainer(id: string, force?: boolean): Promise<void>;
  inspectContainer(id: string): Promise<ContainerDetail>;
  containerLogs(p: { id: string; offset?: number; tail?: number; limit?: number }): Promise<LogPage>;
  containerStats(id: string): Promise<StatsResult>;
  getSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<Settings>;
  listDistros(): Promise<string[]>;
  connection(): Promise<ConnectionStatus>;
  testConnection(): Promise<ConnectionStatus>;
  /** Subscribe to connection changes; returns an unsubscribe function. */
  onConnection(cb: (s: ConnectionStatus) => void): () => void;
}

declare global {
  interface Window {
    ebi: EbiApi;
  }
}
