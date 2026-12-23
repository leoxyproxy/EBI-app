import type { ContainerStatus, CgroupStats } from "../shared/types";

export function formatBytes(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return "-";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : v.toFixed(v < 10 ? 2 : 1)} ${units[i]}`;
}

export function formatTime(iso: string | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "-" : d.toLocaleString();
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "-";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function uptime(startedAt: string | undefined, now = Date.now()): string {
  if (!startedAt) return "-";
  return formatDuration(now - new Date(startedAt).getTime());
}

/** CPU use in percent of one core between two samples of cpu.stat usage_usec. */
export function cpuPercent(prevUsec: number, curUsec: number, elapsedMs: number): number | undefined {
  if (elapsedMs <= 0 || curUsec < prevUsec) return undefined;
  return ((curUsec - prevUsec) / (elapsedMs * 1000)) * 100;
}

export function isRunning(s: ContainerStatus): boolean {
  return s === "running" || s === "starting";
}

export function commandLine(cmd: string[] | undefined): string {
  return (cmd ?? []).map((a) => (/[\s"'\\]/.test(a) || a === "" ? JSON.stringify(a) : a)).join(" ");
}

export function memoryLimit(bytes: number | undefined): string {
  return bytes ? formatBytes(bytes) : "unlimited";
}

export function hasStats(s: CgroupStats | undefined): s is CgroupStats {
  return !!s;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
