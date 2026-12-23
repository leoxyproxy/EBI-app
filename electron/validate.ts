import type { CreateRequest, NetworkMode } from "../shared/types";

const REF_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;
const NETWORKS: NetworkMode[] = ["host", "none", "bridge"];
const MAX = 4096;

export function ref(v: unknown, what = "container"): string {
  if (typeof v !== "string" || !REF_RE.test(v)) throw new TypeError(`invalid ${what} reference`);
  return v;
}

function strArray(v: unknown, what: string, max: number): string[] {
  if (!Array.isArray(v) || v.length > max || v.some((s) => typeof s !== "string" || s.length > MAX || s.includes("\0"))) {
    throw new TypeError(`${what} must be a list of at most ${max} strings`);
  }
  return v as string[];
}

function optString(v: unknown, what: string, max = 256): string | undefined {
  if (v === undefined || v === "") return undefined;
  if (typeof v !== "string" || v.length > max) throw new TypeError(`${what} must be a string`);
  return v;
}

function optNumber(v: unknown, what: string): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new TypeError(`${what} must be a non-negative number`);
  return v === 0 ? undefined : v;
}

/** Strictly validate a create request from the renderer; unknown keys are rejected. */
export function createRequest(v: unknown): CreateRequest {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new TypeError("create request must be an object");
  const o = v as Record<string, unknown>;
  const allowed = new Set(["name", "rootfs", "command", "env", "hostname", "cpus", "memory", "pids_limit", "network", "ports"]);
  for (const k of Object.keys(o)) if (!allowed.has(k)) throw new TypeError(`unknown field "${k}"`);
  const rootfs = optString(o.rootfs, "rootfs", MAX);
  if (!rootfs) throw new TypeError("rootfs is required");
  const command = strArray(o.command, "command", 256);
  if (command.length === 0 || command[0] === "") throw new TypeError("command is required");
  const net = optString(o.network, "network") as NetworkMode | undefined;
  if (net && !NETWORKS.includes(net)) throw new TypeError("network must be host, none or bridge");
  const out: CreateRequest = { rootfs, command };
  const name = optString(o.name, "name", 63);
  if (name) out.name = name;
  if (o.env !== undefined) out.env = strArray(o.env, "env", 256);
  const hostname = optString(o.hostname, "hostname", 63);
  if (hostname) out.hostname = hostname;
  const cpus = optNumber(o.cpus, "cpus");
  if (cpus) out.cpus = cpus;
  const memory = optString(o.memory, "memory", 16);
  if (memory) out.memory = memory;
  const pids = optNumber(o.pids_limit, "pids_limit");
  if (pids) out.pids_limit = Math.floor(pids);
  if (net) out.network = net;
  if (o.ports !== undefined) out.ports = strArray(o.ports, "ports", 64);
  return out;
}

export function logsParams(v: unknown): { id: string; offset?: number; tail?: number; limit?: number } {
  if (typeof v !== "object" || v === null) throw new TypeError("log parameters must be an object");
  const o = v as Record<string, unknown>;
  const num = (x: unknown, what: string, max: number): number | undefined => {
    if (x === undefined) return undefined;
    if (typeof x !== "number" || !Number.isInteger(x) || x < 0 || x > max) throw new TypeError(`${what} must be an integer between 0 and ${max}`);
    return x;
  };
  return { id: ref(o.id), offset: num(o.offset, "offset", Number.MAX_SAFE_INTEGER), tail: num(o.tail, "tail", 5000), limit: num(o.limit, "limit", 5000) };
}

export function timeoutSeconds(v: unknown): number | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 600) throw new TypeError("timeout must be a whole number of seconds between 0 and 600");
  return v;
}
