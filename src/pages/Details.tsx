import { useState } from "react";
import type { ContainerDetail } from "../../shared/types";
import { api } from "../api";
import { Badge, Card, Empty, ErrorBanner, KV } from "../components/ui";
import { commandLine, errorMessage, formatBytes, formatTime, memoryLimit, uptime } from "../format";
import { useLiveStats, usePoll } from "../hooks";

export function Details({ id, go }: { id: string; go: (h: string) => void }) {
  const detail = usePoll<ContainerDetail>(() => api().inspectContainer(id), 2000, [id]);
  const d = detail.data;
  const stats = useLiveStats(d ? [{ ...d, network: d.network.mode }] : undefined).get(id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();

  const act = async (what: "start" | "stop") => {
    setBusy(true);
    setErr(undefined);
    try {
      if (what === "start") await api().startContainer(id);
      else await api().stopContainer(id);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
      detail.refresh();
    }
  };

  if (!d) {
    return (
      <div className="page">
        <h1>Container</h1>
        <ErrorBanner message={detail.error} onRetry={detail.refresh} />
        {!detail.error && <Empty>Loading...</Empty>}
        <button className="btn" onClick={() => go("/containers")}>
          Back to containers
        </button>
      </div>
    );
  }
  const running = d.status === "running";
  const final = d.state.final_stats;
  const statNote = d.stats_note || stats?.reason;
  return (
    <div className="page">
      <div className="page-head">
        <h1>
          {d.name} <Badge status={d.status} />
        </h1>
        <div className="row">
          <button className="btn" onClick={() => go("/containers")}>
            Back
          </button>
          <button className="btn" onClick={() => go(`/logs/${d.id}`)}>
            Logs
          </button>
          {running ? (
            <button className="btn" disabled={busy} onClick={() => act("stop")}>
              {busy ? "Stopping..." : "Stop"}
            </button>
          ) : (
            <button className="btn btn-primary" disabled={busy} onClick={() => act("start")}>
              {busy ? "Starting..." : "Start"}
            </button>
          )}
        </div>
      </div>
      <ErrorBanner message={err ?? detail.error} onRetry={detail.refresh} />
      {d.error && <ErrorBanner message={d.error} />}

      <div className="grid-2">
        <Card title="Configuration">
          <KV
            rows={[
              ["ID", <span className="mono">{d.id}</span>],
              ["Command", <span className="mono">{commandLine(d.config.command)}</span>],
              ["Environment", d.config.env?.length ? <span className="mono">{d.config.env.join(" ")}</span> : "-"],
              ["Hostname", d.config.hostname],
              ["CPU limit", d.config.cpus ? `${d.config.cpus} cores` : "unlimited"],
              ["Memory limit", memoryLimit(d.config.memory_bytes)],
              ["Process limit", d.config.pids_limit ? String(d.config.pids_limit) : "unlimited"],
              ["Created", formatTime(d.config.created_at)],
            ]}
          />
        </Card>
        <Card title="State">
          <KV
            rows={[
              ["Status", d.status],
              ["Started", formatTime(d.started_at)],
              ["Uptime", running ? uptime(d.started_at) : "-"],
              ["Finished", formatTime(d.finished_at)],
              ["Exit code", d.exit_code === undefined ? "-" : String(d.exit_code)],
              ["Monitor PID", d.state.monitor_pid ? String(d.state.monitor_pid) : "-"],
              ["Init PID (host)", d.state.init_pid ? String(d.state.init_pid) : "-"],
              ["Cgroup", d.state.cgroup ? <span className="mono">{d.state.cgroup}</span> : "-"],
            ]}
          />
        </Card>
      </div>

      <Card title="Resources">
        {running && stats?.available ? (
          <div className="tiles small">
            <div className="tile">
              <span className="tile-value">{stats.cpu !== undefined ? `${stats.cpu.toFixed(1)}%` : "..."}</span>
              <span className="tile-label">CPU (of one core)</span>
            </div>
            <div className="tile">
              <span className="tile-value">{formatBytes(stats.memory)}</span>
              <span className="tile-label">Memory (peak {formatBytes(stats.peak)})</span>
            </div>
            <div className="tile">
              <span className="tile-value">{stats.pids}</span>
              <span className="tile-label">Processes</span>
            </div>
            <div className="tile">
              <span className="tile-value">{stats.oomKills}</span>
              <span className="tile-label">OOM kills</span>
            </div>
          </div>
        ) : !running && final ? (
          <p>
            Final values: memory peak {formatBytes(final.memory_peak_bytes)}, CPU time {(final.cpu_usage_usec / 1e6).toFixed(2)}s, OOM kills {final.oom_kills}.
          </p>
        ) : (
          <Empty>Statistics are not available{running && statNote ? `: ${statNote}` : d.status !== "running" ? " while the container is not running." : "."}</Empty>
        )}
      </Card>

      <Card title="Processes">
        {d.processes.length === 0 ? (
          <Empty>{running ? "No processes found." : "The container is not running."}</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>PID (host)</th>
                <th>PPID</th>
                <th>State</th>
                <th>Command</th>
              </tr>
            </thead>
            <tbody>
              {d.processes.map((p) => (
                <tr key={p.pid}>
                  <td>{p.pid}</td>
                  <td>{p.ppid}</td>
                  <td>{p.state}</td>
                  <td className="mono">{p.command}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <div className="grid-2">
        <Card title="Filesystem">
          <KV
            rows={[
              ["Root filesystem (read-only)", <span className="mono">{d.filesystem.rootfs}</span>],
              ["Container directory", <span className="mono">{d.filesystem.directory}</span>],
              [
                "Writable layer",
                `${formatBytes(d.filesystem.writable_layer_bytes)} in ${d.filesystem.writable_layer_files} file(s)${d.filesystem.writable_layer_scan_truncated ? " (scan truncated)" : ""}`,
              ],
            ]}
          />
        </Card>
        <Card title="Network">
          <KV
            rows={[
              ["Mode", d.network.mode],
              ["Address", d.network.ip ?? "-"],
              ["Gateway", d.network.gateway ?? "-"],
              ["Published ports", d.network.ports?.length ? <span className="mono">{d.network.ports.join(", ")}</span> : "-"],
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
