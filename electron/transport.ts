import { spawn } from "node:child_process";
import type { Settings } from "../shared/types";

export interface Transport {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
  uid?: number;
  gid?: number;
}

const DISTRO_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const PATH_RE = /^\/[A-Za-z0-9_./+@-]{1,255}$/;

export function validateDistro(d: string): string {
  if (!DISTRO_RE.test(d)) throw new TypeError(`invalid WSL distribution name "${d}"`);
  return d;
}

export function validateEbiPath(p: string): string {
  if (!PATH_RE.test(p) || p.includes("..")) throw new TypeError(`invalid path to the ebi binary "${p}": use an absolute Linux path such as /usr/local/bin/ebi`);
  return p;
}

export function validateDataDir(p: string): string {
  if (p !== "" && (!PATH_RE.test(p) || p.includes(".."))) throw new TypeError(`invalid data directory "${p}": use an absolute Linux path or leave it empty`);
  return p;
}

/**
 * Build the command that starts the bridge to the runtime.
 *
 * On Windows: `wsl.exe -d <distro> --exec <ebi> bridge`. `--exec` runs the
 * program without the login shell, so profile scripts cannot write to the
 * protocol stream. On other platforms (development, future native Linux
 * support) the binary is started directly. EBI_DESKTOP_TRANSPORT (a JSON
 * {command,args}) overrides everything, for tests.
 */
export function buildTransport(s: Settings, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): Transport {
  if (env.EBI_DESKTOP_TRANSPORT) {
    const o = JSON.parse(env.EBI_DESKTOP_TRANSPORT) as Transport;
    if (typeof o.command !== "string" || !Array.isArray(o.args)) throw new TypeError("EBI_DESKTOP_TRANSPORT must be {command, args}");
    return o;
  }
  const ebi = validateEbiPath(s.ebiPath);
  const data = validateDataDir(s.dataDir);
  const bridge = ["bridge", ...(data ? ["--data-dir", data] : [])];
  if (platform === "win32") {
    return { command: "wsl.exe", args: ["-d", validateDistro(s.distro), "--exec", ebi, ...bridge] };
  }
  return { command: ebi, args: bridge };
}

/** wsl.exe prints UTF-16LE; decode the output of `wsl.exe -l -q`. */
export function parseDistroList(out: Buffer): string[] {
  return out
    .toString("utf16le")
    .replace(/\uFEFF/g, "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\0/g, "").trim())
    .filter((l) => DISTRO_RE.test(l));
}

export function listDistros(platform: NodeJS.Platform = process.platform): Promise<string[]> {
  if (platform !== "win32") return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const child = spawn("wsl.exe", ["-l", "-q"], { windowsHide: true });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", (e) => reject(new Error(`cannot run wsl.exe: ${e.message}`)));
    child.on("close", () => resolve(parseDistroList(Buffer.concat(chunks))));
  });
}
