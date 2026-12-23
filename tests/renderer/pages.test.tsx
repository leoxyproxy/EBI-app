// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContainerInfo, Settings } from "../../shared/types";
import { Containers } from "../../src/pages/Containers";
import { Dashboard } from "../../src/pages/Dashboard";
import { Logs } from "../../src/pages/Logs";

const settings: Settings = {
  distro: "Ubuntu", ebiPath: "/usr/local/bin/ebi", dataDir: "", theme: "system",
  defaults: { cpus: "", memory: "256m", pidsLimit: "", network: "none", publishIp: "127.0.0.1" },
};
const c = (o: Partial<ContainerInfo>): ContainerInfo => ({
  id: "aaaaaaaaaaaa", name: "web", status: "exited", rootfs: "/r", command: ["sleep", "60"], network: "none", created_at: "2026-01-01T00:00:00Z", ...o,
});

let ebi: Record<string, ReturnType<typeof vi.fn>>;
beforeEach(() => {
  ebi = {
    listContainers: vi.fn(async () => [c({}), c({ id: "bbbbbbbbbbbb", name: "db", status: "running" })]),
    startContainer: vi.fn(async () => c({ status: "running" })),
    stopContainer: vi.fn(async () => c({})),
    deleteContainer: vi.fn(async () => undefined),
    createContainer: vi.fn(async (r: { name?: string }) => c({ id: "cccccccccccc", name: r.name ?? "new", status: "created" })),
    containerStats: vi.fn(async () => ({ available: false, reason: "cgroup_v2: not unified", time: new Date().toISOString() })),
    runtimeInfo: vi.fn(async () => ({ version: "t", protocol: 1, pid: 1, euid: 1000, data_dir: "/d", socket: "/s" })),
    runtimeFeatures: vi.fn(async () => ({
      environment: { kernel: "6.x", wsl: false, euid: 1000, data_dir: "/d", data_dir_fs: "ext4" },
      features: [
        { name: "user_namespace", state: "supported", required: true },
        { name: "cgroup_v2", state: "unsupported", required: false, reason: "hybrid hierarchy", remediation: "enable v2" },
      ],
    })),
    containerLogs: vi.fn(async () => ({
      entries: [
        { time: "2026-01-01T00:00:00Z", stream: "out", message: "hello world" },
        { time: "2026-01-01T00:00:01Z", stream: "err", message: "something failed" },
      ],
      next_offset: 100, size: 100, running: false,
    })),
  };
  (window as unknown as { ebi: unknown }).ebi = ebi;
});
afterEach(cleanup);

describe("Containers page", () => {
  it("lists real data from the API and starts or stops by id", async () => {
    const go = vi.fn();
    render(<Containers connected settings={settings} go={go} />);
    expect(await screen.findByText("web")).toBeTruthy();
    expect(screen.getByText("db")).toBeTruthy();
    fireEvent.click(screen.getAllByText("Start")[0]);
    await waitFor(() => expect(ebi.startContainer).toHaveBeenCalledWith("aaaaaaaaaaaa"));
    fireEvent.click(screen.getByText("Stop"));
    await waitFor(() => expect(ebi.stopContainer).toHaveBeenCalledWith("bbbbbbbbbbbb"));
    fireEvent.click(screen.getAllByText("Logs")[0]);
    expect(go).toHaveBeenCalledWith("/logs/aaaaaaaaaaaa");
  });

  it("shows the runtime's error instead of failing silently", async () => {
    ebi.startContainer.mockRejectedValueOnce(new Error("start failed: veth_host_link unsupported"));
    render(<Containers connected settings={settings} go={vi.fn()} />);
    await screen.findByText("web");
    fireEvent.click(screen.getAllByText("Start")[0]);
    expect(await screen.findByText(/veth_host_link unsupported/)).toBeTruthy();
  });

  it("asks before deleting and deletes with force", async () => {
    render(<Containers connected settings={settings} go={vi.fn()} />);
    await screen.findByText("web");
    fireEvent.click(screen.getAllByText("Delete")[0]);
    expect(screen.getByText(/removes the container and its writable layer/)).toBeTruthy();
    expect(ebi.deleteContainer).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByText("Delete").at(-1)!);
    await waitFor(() => expect(ebi.deleteContainer).toHaveBeenCalledWith("aaaaaaaaaaaa", true));
  });

  it("builds the create request from the form (command parsing, defaults, ports)", async () => {
    render(<Containers connected settings={settings} go={vi.fn()} />);
    await screen.findByText("web");
    fireEvent.click(screen.getByText("New container"));
    fireEvent.change(screen.getByPlaceholderText("web"), { target: { value: "box" } });
    fireEvent.change(screen.getByPlaceholderText("/home/you/rootfs/busybox"), { target: { value: "/home/me/rootfs" } });
    fireEvent.change(screen.getByPlaceholderText(/sh -c/), { target: { value: `sh -c "echo hi; sleep 5"` } });
    fireEvent.change(screen.getAllByRole("textbox").find((e) => (e as HTMLTextAreaElement).rows === 2 && !(e as HTMLTextAreaElement).disabled && (e as HTMLElement).closest("label")?.textContent?.includes("Publish"))!, { target: { value: "8080:80" } });
    fireEvent.click(screen.getByText("Create"));
    await waitFor(() => expect(ebi.createContainer).toHaveBeenCalled());
    expect(ebi.createContainer).toHaveBeenCalledWith({
      rootfs: "/home/me/rootfs", command: ["sh", "-c", "echo hi; sleep 5"], network: "none", name: "box", memory: "256m", ports: ["127.0.0.1:8080:80"],
    });
    await waitFor(() => expect(ebi.startContainer).toHaveBeenCalledWith("cccccccccccc"));
  });

  it("validates locally before calling the runtime", async () => {
    render(<Containers connected settings={settings} go={vi.fn()} />);
    await screen.findByText("web");
    fireEvent.click(screen.getByText("New container"));
    fireEvent.change(screen.getByPlaceholderText("/home/you/rootfs/busybox"), { target: { value: "/r" } });
    fireEvent.change(screen.getByPlaceholderText(/sh -c/), { target: { value: `echo "unterminated` } });
    fireEvent.click(screen.getByText("Create"));
    expect(await screen.findByText(/unterminated/)).toBeTruthy();
    expect(ebi.createContainer).not.toHaveBeenCalled();
  });

  it("does not offer to create containers while disconnected", async () => {
    ebi.listContainers.mockRejectedValue(new Error("not connected"));
    render(<Containers connected={false} settings={settings} go={vi.fn()} />);
    expect((screen.getByText("New container") as HTMLButtonElement).disabled).toBe(true);
    expect(await screen.findByText(/Not connected to the EBI runtime/)).toBeTruthy();
  });
});

describe("Dashboard", () => {
  it("counts real containers and says why statistics are unavailable", async () => {
    render(<Dashboard connection={{ state: "connected", hello: { hello: "ebi-api", protocol: 1, version: "t", pid: 1 } }} go={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Running").previousSibling?.textContent).toBe("1"));
    expect(screen.getByText("Stopped").previousSibling?.textContent).toBe("1");
    expect(await screen.findByText(/CPU and memory are not available for 1 running container/)).toBeTruthy();
    expect(await screen.findByText(/cgroup_v2: not unified/)).toBeTruthy();
    expect(await screen.findByText(/hybrid hierarchy/)).toBeTruthy();
    expect(await screen.findByText(/1 of 2 kernel features supported/)).toBeTruthy();
  });

  it("explains a missing connection", async () => {
    ebi.listContainers.mockRejectedValue(new Error("x"));
    render(<Dashboard connection={{ state: "disconnected", error: "no distribution with that name" }} go={vi.fn()} />);
    expect(screen.getByText(/Not connected to the EBI runtime. no distribution with that name/)).toBeTruthy();
  });
});

describe("Logs page", () => {
  it("shows both streams, filters and follows from the server's offset", async () => {
    render(<Logs id="aaaaaaaaaaaa" connected go={vi.fn()} />);
    expect(await screen.findByText("hello world")).toBeTruthy();
    expect(screen.getByText("something failed").parentElement?.className).toContain("log-err");
    expect(ebi.containerLogs).toHaveBeenCalledWith({ id: "aaaaaaaaaaaa", tail: 500 });
    fireEvent.change(screen.getByLabelText("Filter"), { target: { value: "FAILED" } });
    expect(screen.queryByText("hello world")).toBeNull();
    expect(screen.getByText("something failed")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter"), { target: { value: "zzz" } });
    expect(screen.getByText("No line matches the filter.")).toBeTruthy();
  });

  it("asks for a container when none is selected", () => {
    render(<Logs id={undefined} connected go={vi.fn()} />);
    expect(screen.getByText("Choose a container to see its output.")).toBeTruthy();
  });
});
