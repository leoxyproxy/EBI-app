import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { NetworkMode, Settings } from "../shared/types";
import { validateDataDir, validateDistro, validateEbiPath } from "./transport";

export const DEFAULT_SETTINGS: Settings = {
  distro: "Ubuntu",
  ebiPath: "/usr/local/bin/ebi",
  dataDir: "",
  theme: "system",
  defaults: { cpus: "", memory: "", pidsLimit: "", network: "none", publishIp: "127.0.0.1" },
};

const NETWORKS: NetworkMode[] = ["host", "none", "bridge"];

/** Validate untrusted settings (from the renderer or from disk). Throws TypeError. */
export function sanitizeSettings(v: unknown): Settings {
  if (typeof v !== "object" || v === null) throw new TypeError("settings must be an object");
  const o = v as Record<string, unknown>;
  const d = (o.defaults ?? {}) as Record<string, unknown>;
  const str = (x: unknown, what: string, max = 256): string => {
    if (typeof x !== "string" || x.length > max) throw new TypeError(`${what} must be a string of at most ${max} characters`);
    return x;
  };
  const theme = str(o.theme, "theme");
  if (theme !== "system" && theme !== "light" && theme !== "dark") throw new TypeError("theme must be system, light or dark");
  const network = str(d.network, "default network") as NetworkMode;
  if (!NETWORKS.includes(network)) throw new TypeError("default network must be host, none or bridge");
  const cpus = str(d.cpus, "default CPUs", 16);
  const memory = str(d.memory, "default memory", 16);
  const pids = str(d.pidsLimit, "default process limit", 16);
  if (cpus !== "" && !(Number(cpus) > 0)) throw new TypeError("default CPUs must be a positive number");
  if (memory !== "" && !/^[0-9]+[kKmMgG]?$/.test(memory)) throw new TypeError("default memory must look like 128m or 1g");
  if (pids !== "" && !/^[0-9]+$/.test(pids)) throw new TypeError("default process limit must be a whole number");
  const publishIp = str(d.publishIp, "default publish address", 45);
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(publishIp)) throw new TypeError("default publish address must be an IPv4 address");
  return {
    distro: validateDistro(str(o.distro, "distro", 64)),
    ebiPath: validateEbiPath(str(o.ebiPath, "ebi path")),
    dataDir: validateDataDir(str(o.dataDir, "data directory")),
    theme,
    defaults: { cpus, memory, pidsLimit: pids, network, publishIp },
  };
}

export function loadSettings(file: string): Settings {
  try {
    return sanitizeSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(readFileSync(file, "utf8")), defaults: { ...DEFAULT_SETTINGS.defaults, ...(JSON.parse(readFileSync(file, "utf8")).defaults ?? {}) } });
  } catch {
    return structuredClone(DEFAULT_SETTINGS); // missing or damaged file: start from defaults
  }
}

export function saveSettings(file: string, s: Settings): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, file);
}
