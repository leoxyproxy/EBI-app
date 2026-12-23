// Types of the EBI management API (see docs/phase5-6.md). They mirror the JSON
// produced by the Go runtime; nothing here is invented client-side.

export type ContainerStatus = "created" | "starting" | "running" | "exited";
export type NetworkMode = "host" | "none" | "bridge";

export interface ContainerInfo {
  id: string;
  name: string;
  status: ContainerStatus;
  rootfs: string;
  command: string[];
  network: NetworkMode;
  ip?: string;
  ports?: string[];
  cpus?: number;
  memory_bytes?: number;
  pids_limit?: number;
  created_at: string;
  started_at?: string;
  finished_at?: string;
  exit_code?: number;
  error?: string;
}

export interface CreateRequest {
  name?: string;
  rootfs: string;
  command: string[];
  env?: string[];
  hostname?: string;
  cpus?: number;
  memory?: string;
  pids_limit?: number;
  network?: NetworkMode;
  ports?: string[];
}

export interface ContainerConfig {
  id: string;
  name: string;
  rootfs: string;
  command: string[];
  env?: string[];
  hostname: string;
  cpus?: number;
  memory_bytes?: number;
  pids_limit?: number;
  network: NetworkMode;
  ports?: string[];
  created_at: string;
}

export interface CgroupStats {
  memory_current_bytes: number;
  memory_peak_bytes: number;
  oom_kills: number;
  cpu_usage_usec: number;
  cpu_user_usec: number;
  cpu_system_usec: number;
  cpu_throttled_usec: number;
  cpu_throttled_periods: number;
  pids_current: number;
  unavailable?: string[];
}

export interface ContainerState {
  status: ContainerStatus;
  monitor_pid?: number;
  init_pid?: number;
  started_at?: string;
  finished_at?: string;
  exit_code?: number;
  error?: string;
  cgroup?: string;
  ip?: string;
  stats_note?: string;
  final_stats?: CgroupStats;
}

export interface ProcessInfo {
  pid: number;
  ppid: number;
  state: string;
  command: string;
}

export interface NetworkDetail {
  mode: NetworkMode;
  ip?: string;
  gateway?: string;
  ports?: string[];
}

export interface ContainerDetail extends Omit<ContainerInfo, "network"> {
  config: ContainerConfig;
  state: ContainerState;
  processes: ProcessInfo[];
  filesystem: {
    rootfs: string;
    directory: string;
    writable_layer_bytes: number;
    writable_layer_files: number;
    writable_layer_scan_truncated?: boolean;
  };
  network: NetworkDetail;
  stats_note?: string;
}

export interface LogEntry {
  time: string;
  stream: "out" | "err";
  message: string;
}

export interface LogPage {
  entries: LogEntry[];
  next_offset: number;
  size: number;
  running: boolean;
}

export interface StatsResult {
  available: boolean;
  reason?: string;
  time: string;
  stats?: CgroupStats;
}

export interface RuntimeInfo {
  version: string;
  protocol: number;
  pid: number;
  euid: number;
  data_dir: string;
  socket: string;
}

export type FeatureState = "supported" | "unsupported" | "unknown";

export interface FeatureResult {
  name: string;
  state: FeatureState;
  required: boolean;
  reason?: string;
  errno?: number;
  remediation?: string;
}

export interface FeatureReport {
  environment: { kernel: string; wsl: boolean; euid: number; data_dir: string; data_dir_fs: string };
  features: FeatureResult[];
}

export interface Hello {
  hello: string;
  protocol: number;
  version: string;
  pid: number;
}

// Desktop-side settings (stored in the app's user data folder).
export interface Settings {
  distro: string;
  ebiPath: string;
  dataDir: string;
  theme: "system" | "light" | "dark";
  defaults: {
    cpus: string;
    memory: string;
    pidsLimit: string;
    network: NetworkMode;
    publishIp: string;
  };
}

export type ConnectionState = "disconnected" | "connecting" | "connected";

export interface ConnectionStatus {
  state: ConnectionState;
  hello?: Hello;
  error?: string;
}

export interface ApiError {
  code: string;
  message: string;
}
