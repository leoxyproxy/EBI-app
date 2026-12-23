import { describe, expect, it } from "vitest";
import { parseEnv, parsePorts, splitCommand } from "../../src/command";
import { commandLine, cpuPercent, formatBytes, formatDuration, isRunning, memoryLimit } from "../../src/format";

describe("splitCommand", () => {
  it("splits like a shell for the common cases", () => {
    expect(splitCommand("sleep 60")).toEqual(["sleep", "60"]);
    expect(splitCommand(`sh -c "echo hello; sleep 60"`)).toEqual(["sh", "-c", "echo hello; sleep 60"]);
    expect(splitCommand(`sh -c 'echo "hi there"'`)).toEqual(["sh", "-c", 'echo "hi there"']);
    expect(splitCommand(String.raw`echo a\ b`)).toEqual(["echo", "a b"]);
    expect(splitCommand(`  a   b  `)).toEqual(["a", "b"]);
    expect(splitCommand(`echo ""`)).toEqual(["echo", ""]);
    expect(splitCommand("")).toEqual([]);
    expect(splitCommand(String.raw`echo "a\"b"`)).toEqual(["echo", 'a"b']);
  });
  it("reports unterminated quotes instead of guessing", () => {
    expect(() => splitCommand(`echo "oops`)).toThrow(/unterminated/);
  });
});

describe("env and ports", () => {
  it("parses KEY=VALUE lines and rejects the rest", () => {
    expect(parseEnv("A=1\n\n B=two words \n")).toEqual(["A=1", "B=two words"]);
    expect(() => parseEnv("novalue")).toThrow(/KEY=VALUE/);
    expect(() => parseEnv("1BAD=x")).toThrow();
  });
  it("adds the default address only to short port specs", () => {
    expect(parsePorts("8080:80\n0.0.0.0:9000:90\n\n7000:70/tcp", "127.0.0.1")).toEqual(["127.0.0.1:8080:80", "0.0.0.0:9000:90", "127.0.0.1:7000:70/tcp"]);
  });
});

describe("format", () => {
  it("formats sizes, durations and limits", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.50 KiB");
    expect(formatBytes(64 * 1024 * 1024)).toBe("64.0 MiB");
    expect(formatBytes(undefined)).toBe("-");
    expect(formatDuration(4000)).toBe("4s");
    expect(formatDuration(125000)).toBe("2m 5s");
    expect(formatDuration(3 * 3600 * 1000 + 60000)).toBe("3h 1m");
    expect(memoryLimit(0)).toBe("unlimited");
    expect(memoryLimit(1 << 30)).toBe("1.00 GiB");
  });
  it("computes CPU percent from usage samples and refuses nonsense", () => {
    expect(cpuPercent(0, 500_000, 1000)).toBeCloseTo(50);
    expect(cpuPercent(0, 2_000_000, 1000)).toBeCloseTo(200);
    expect(cpuPercent(10, 5, 1000)).toBeUndefined();
    expect(cpuPercent(0, 5, 0)).toBeUndefined();
  });
  it("renders commands and states", () => {
    expect(commandLine(["sh", "-c", "echo hi"])).toBe('sh -c "echo hi"');
    expect(isRunning("running")).toBe(true);
    expect(isRunning("exited")).toBe(false);
  });
});
