import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildTransport, parseDistroList, validateDataDir, validateDistro, validateEbiPath } from "../../electron/transport";
import { DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings } from "../../electron/settings";
import { createRequest, logsParams, ref, timeoutSeconds } from "../../electron/validate";
import { CSP, isAllowedNavigation, webPreferences } from "../../electron/security";

describe("transport", () => {
  it("builds the wsl.exe command with --exec on Windows", () => {
    const t = buildTransport({ ...DEFAULT_SETTINGS, distro: "Ubuntu-24.04", ebiPath: "/home/me/.local/bin/ebi", dataDir: "/data/ebi" }, "win32", {});
    expect(t).toEqual({ command: "wsl.exe", args: ["-d", "Ubuntu-24.04", "--exec", "/home/me/.local/bin/ebi", "bridge", "--data-dir", "/data/ebi"] });
  });

  it("starts the binary directly elsewhere", () => {
    expect(buildTransport(DEFAULT_SETTINGS, "linux", {})).toEqual({ command: "/usr/local/bin/ebi", args: ["bridge"] });
  });

  it("honours the test override only when it is well formed", () => {
    expect(buildTransport(DEFAULT_SETTINGS, "win32", { EBI_DESKTOP_TRANSPORT: '{"command":"node","args":["x"]}' })).toEqual({ command: "node", args: ["x"] });
    expect(() => buildTransport(DEFAULT_SETTINGS, "win32", { EBI_DESKTOP_TRANSPORT: '{"command":1}' })).toThrow(TypeError);
  });

  it("rejects values that could inject arguments", () => {
    for (const d of ["-e", "a b", "a;b", 'a"b', "", "x".repeat(65), "--exec"]) expect(() => validateDistro(d)).toThrow(TypeError);
    for (const p of ["ebi", "/a b", "/a/../b", "/a;rm", "", "/a$(x)", "-bridge"]) expect(() => validateEbiPath(p)).toThrow(TypeError);
    expect(() => validateDataDir("relative")).toThrow(TypeError);
    expect(validateDataDir("")).toBe("");
    expect(validateDistro("Ubuntu-22.04")).toBe("Ubuntu-22.04");
  });

  it("decodes the UTF-16LE output of wsl.exe -l -q", () => {
    const out = Buffer.from("\uFEFFUbuntu\r\nDebian\r\ndocker-desktop\r\n\r\n", "utf16le");
    expect(parseDistroList(out)).toEqual(["Ubuntu", "Debian", "docker-desktop"]);
    expect(parseDistroList(Buffer.from("Weird name!\r\n", "utf16le"))).toEqual([]);
  });
});

describe("settings", () => {
  it("round-trips and survives a damaged file", () => {
    const dir = mkdtempSync(join(tmpdir(), "ebi-settings-"));
    const f = join(dir, "s", "settings.json");
    expect(loadSettings(f)).toEqual(DEFAULT_SETTINGS);
    const s = { ...DEFAULT_SETTINGS, distro: "Debian", theme: "dark" as const };
    saveSettings(f, s);
    expect(loadSettings(f)).toEqual(s);
    writeFileSync(f, "{ not json");
    expect(loadSettings(f)).toEqual(DEFAULT_SETTINGS);
    writeFileSync(f, JSON.stringify({ distro: "bad name!" }));
    expect(loadSettings(f)).toEqual(DEFAULT_SETTINGS);
    expect(readFileSync(f, "utf8")).toContain("bad name!"); // the bad file is left alone, only ignored
  });

  it("validates everything coming from the renderer", () => {
    expect(sanitizeSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    const bad: unknown[] = [
      null, 5, { ...DEFAULT_SETTINGS, theme: "neon" }, { ...DEFAULT_SETTINGS, distro: "x y" },
      { ...DEFAULT_SETTINGS, ebiPath: "ebi" },
      { ...DEFAULT_SETTINGS, defaults: { ...DEFAULT_SETTINGS.defaults, network: "overlay" } },
      { ...DEFAULT_SETTINGS, defaults: { ...DEFAULT_SETTINGS.defaults, memory: "lots" } },
      { ...DEFAULT_SETTINGS, defaults: { ...DEFAULT_SETTINGS.defaults, cpus: "-1" } },
      { ...DEFAULT_SETTINGS, defaults: { ...DEFAULT_SETTINGS.defaults, publishIp: "localhost" } },
      { ...DEFAULT_SETTINGS, defaults: { ...DEFAULT_SETTINGS.defaults, pidsLimit: "1.5" } },
    ];
    for (const b of bad) expect(() => sanitizeSettings(b)).toThrow(TypeError);
    const ok = sanitizeSettings({ ...DEFAULT_SETTINGS, extra: "dropped", defaults: { ...DEFAULT_SETTINGS.defaults, memory: "256m", cpus: "0.5" } });
    expect(ok).not.toHaveProperty("extra");
    expect(ok.defaults.memory).toBe("256m");
  });
});

describe("IPC input validation", () => {
  it("accepts container references and rejects anything path-like", () => {
    for (const ok of ["web", "a1b2c3d4e5f6", "my_box.1"]) expect(ref(ok)).toBe(ok);
    for (const bad of ["", "../x", "a/b", " x", "-x", "a".repeat(64), 5, null, undefined, {}, "x\0y"]) expect(() => ref(bad)).toThrow(TypeError);
  });

  it("validates create requests strictly", () => {
    const ok = createRequest({ rootfs: "/r", command: ["sh", "-c", "x"], name: "w", cpus: 0.5, memory: "64m", pids_limit: 10, network: "none", ports: ["127.0.0.1:1:2"], env: ["A=1"] });
    expect(ok).toMatchObject({ rootfs: "/r", cpus: 0.5, memory: "64m", pids_limit: 10, network: "none" });
    expect(createRequest({ rootfs: "/r", command: ["x"], cpus: 0, memory: "", name: "" })).toEqual({ rootfs: "/r", command: ["x"] });
    const bad: unknown[] = [
      null, [], { command: ["x"] }, { rootfs: "/r" }, { rootfs: "/r", command: [] }, { rootfs: "/r", command: [""] },
      { rootfs: "/r", command: ["x"], bogus: 1 }, { rootfs: "/r", command: ["x"], network: "overlay" },
      { rootfs: "/r", command: ["x"], cpus: -1 }, { rootfs: "/r", command: ["x"], cpus: "1" },
      { rootfs: "/r", command: [1] }, { rootfs: "/r", command: ["a\0b"] }, { rootfs: "/r", command: Array(300).fill("x") },
      { rootfs: "/r", command: ["x"], name: "n".repeat(64) },
    ];
    for (const b of bad) expect(() => createRequest(b)).toThrow(TypeError);
  });

  it("validates log parameters and timeouts", () => {
    expect(logsParams({ id: "web", tail: 100 })).toEqual({ id: "web", offset: undefined, tail: 100, limit: undefined });
    for (const b of [null, { id: "web", tail: -1 }, { id: "web", limit: 99999 }, { id: "web", offset: 1.5 }, { id: "../x" }]) expect(() => logsParams(b)).toThrow(TypeError);
    expect(timeoutSeconds(undefined)).toBeUndefined();
    expect(timeoutSeconds(30)).toBe(30);
    for (const b of [-1, 601, 1.5, "5", NaN]) expect(() => timeoutSeconds(b)).toThrow(TypeError);
  });
});

describe("window security", () => {
  it("locks the renderer down", () => {
    const p = webPreferences("/x/preload.js");
    expect(p).toMatchObject({ contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false });
    expect(p.preload).toBe("/x/preload.js");
  });

  it("allows only the app's own page", () => {
    const dir = process.platform === "win32" ? "C:\\app\\dist" : "/app/dist";
    const own = process.platform === "win32" ? "file:///C:/app/dist/index.html" : "file:///app/dist/index.html";
    expect(isAllowedNavigation(own, dir)).toBe(true);
    expect(isAllowedNavigation(own + "#/containers", dir)).toBe(true);
    for (const u of ["https://example.com/", "file:///etc/passwd", "file:///app/dist/other.html", "javascript:alert(1)", "data:text/html,x", "not a url"]) {
      expect(isAllowedNavigation(u, dir)).toBe(false);
    }
  });

  it("has a CSP without eval, inline scripts or network access", () => {
    expect(CSP).toContain("default-src 'none'");
    expect(CSP).toContain("connect-src 'none'");
    expect(CSP).not.toMatch(/unsafe-eval|unsafe-inline|\*/);
    const html = readFileSync(join(__dirname, "..", "..", "index.html"), "utf8");
    expect(html).toContain(CSP); // the page's own meta tag is the same policy
  });
});
