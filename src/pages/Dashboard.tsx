import type { ConnectionStatus, ContainerInfo } from "../../shared/types";
import { api } from "../api";
import { Card, Empty, ErrorBanner } from "../components/ui";
import { formatBytes, memoryLimit } from "../format";
import { useLiveStats, usePoll } from "../hooks";

export function Dashboard({ connection, go }: { connection: ConnectionStatus; go: (h: string) => void }) {
  const connected = connection.state === "connected";
  const containers = usePoll<ContainerInfo[]>(() => api().listContainers(), 2000, [connected]);
  const info = usePoll(() => api().runtimeInfo(), 30000, [connected]);
  const features = usePoll(() => api().runtimeFeatures(), 60000, [connected]);
  const list = containers.data ?? [];
  const running = list.filter((c) => c.status === "running");
  const stopped = list.filter((c) => c.status === "exited" || c.status === "created");
  const stats = useLiveStats(list);

  let cpu = 0;
  let mem = 0;
  let measured = 0;
  let unavailable = 0;
  for (const c of running) {
    const s = stats.get(c.id);
    if (s?.available) {
      measured++;
      mem += s.memory ?? 0;
      cpu += s.cpu ?? 0;
    } else if (s) unavailable++;
  }
  const reasons = [...new Set([...stats.values()].filter((s) => !s.available && s.reason).map((s) => s.reason))];
  const bad = (features.data?.features ?? []).filter((f) => f.state !== "supported");

  return (
    <div className="page">
      <h1>Dashboard</h1>
      {!connected && (
        <div className="banner banner-warn" role="status">
          <span>
            {connection.state === "connecting" ? "Connecting to the EBI runtime..." : `Not connected to the EBI runtime. ${connection.error ?? ""}`}
          </span>
          <button className="btn btn-small" onClick={() => go("/settings")}>
            Connection settings
          </button>
        </div>
      )}
      <ErrorBanner message={connected ? containers.error : undefined} onRetry={containers.refresh} />

      <div className="tiles">
        <div className="tile">
          <span className="tile-value">{running.length}</span>
          <span className="tile-label">Running</span>
        </div>
        <div className="tile">
          <span className="tile-value">{stopped.length}</span>
          <span className="tile-label">Stopped</span>
        </div>
        <div className="tile">
          <span className="tile-value">{measured ? `${cpu.toFixed(1)}%` : "-"}</span>
          <span className="tile-label">CPU (of one core)</span>
        </div>
        <div className="tile">
          <span className="tile-value">{measured ? formatBytes(mem) : "-"}</span>
          <span className="tile-label">Memory in use</span>
        </div>
      </div>
      {running.length > 0 && unavailable > 0 && (
        <p className="note">
          CPU and memory are not available for {unavailable} running container{unavailable === 1 ? "" : "s"}: {reasons.join("; ") || "unknown reason"}
        </p>
      )}

      <div className="grid-2">
        <Card title="Running containers" actions={<button className="btn btn-small" onClick={() => go("/containers")}>All containers</button>}>
          {running.length === 0 ? (
            <Empty>{connected ? "No container is running." : "Connect to the runtime to see containers."}</Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>CPU</th>
                  <th>Memory</th>
                  <th>Limit</th>
                </tr>
              </thead>
              <tbody>
                {running.map((c) => {
                  const s = stats.get(c.id);
                  return (
                    <tr key={c.id} className="clickable" onClick={() => go(`/containers/${c.id}`)}>
                      <td>{c.name}</td>
                      <td>{s?.available && s.cpu !== undefined ? `${s.cpu.toFixed(1)}%` : "-"}</td>
                      <td>{s?.available ? formatBytes(s.memory) : "-"}</td>
                      <td>{memoryLimit(c.memory_bytes)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Runtime status">
          {connected && info.data ? (
            <dl className="kv">
              <div>
                <dt>Version</dt>
                <dd>{info.data.version}</dd>
              </div>
              <div>
                <dt>Running as</dt>
                <dd>{info.data.euid === 0 ? "root (identity mapping)" : `uid ${info.data.euid} (rootless)`}</dd>
              </div>
              <div>
                <dt>Kernel</dt>
                <dd>{features.data?.environment.kernel ?? "-"}</dd>
              </div>
              <div>
                <dt>Data directory</dt>
                <dd>
                  {info.data.data_dir} {features.data ? `(${features.data.environment.data_dir_fs})` : ""}
                </dd>
              </div>
            </dl>
          ) : (
            <Empty>{connected ? "Loading..." : "No runtime connection."}</Empty>
          )}
          {features.data && (
            <>
              <p className="note">
                {features.data.features.length - bad.length} of {features.data.features.length} kernel features supported.
              </p>
              {bad.length > 0 && (
                <ul className="issues">
                  {bad.map((f) => (
                    <li key={f.name}>
                      <strong>{f.name}</strong> <span className={`pill pill-${f.state}`}>{f.state}</span>
                      <div className="muted">{f.reason}</div>
                    </li>
                  ))}
                </ul>
              )}
              <button className="btn btn-small" onClick={() => go("/settings")}>
                Details in Settings
              </button>
            </>
          )}
          <ErrorBanner message={connected ? features.error ?? info.error : undefined} />
        </Card>
      </div>
    </div>
  );
}
