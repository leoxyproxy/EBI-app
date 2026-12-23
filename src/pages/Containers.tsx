import { useState } from "react";
import type { ContainerInfo, CreateRequest, NetworkMode, Settings } from "../../shared/types";
import { api } from "../api";
import { parseEnv, parsePorts, splitCommand } from "../command";
import { Badge, Empty, ErrorBanner, Modal } from "../components/ui";
import { commandLine, errorMessage, formatTime } from "../format";
import { usePoll } from "../hooks";

export function Containers({ connected, settings, go }: { connected: boolean; settings: Settings | undefined; go: (h: string) => void }) {
  const list = usePoll<ContainerInfo[]>(() => api().listContainers(), 2000, [connected]);
  const [busy, setBusy] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<ContainerInfo>();

  const act = async (c: ContainerInfo, what: "start" | "stop") => {
    setBusy(c.id);
    setActionError(undefined);
    try {
      if (what === "start") await api().startContainer(c.id);
      else await api().stopContainer(c.id);
    } catch (e) {
      setActionError(`${what} ${c.name}: ${errorMessage(e)}`);
    } finally {
      setBusy(undefined);
      list.refresh();
    }
  };

  const remove = async (c: ContainerInfo) => {
    setBusy(c.id);
    setActionError(undefined);
    try {
      await api().deleteContainer(c.id, true);
      setDeleting(undefined);
    } catch (e) {
      setActionError(`delete ${c.name}: ${errorMessage(e)}`);
    } finally {
      setBusy(undefined);
      list.refresh();
    }
  };

  const rows = list.data ?? [];
  return (
    <div className="page">
      <div className="page-head">
        <h1>Containers</h1>
        <div className="row">
          <button className="btn" onClick={list.refresh}>
            Refresh
          </button>
          <button className="btn btn-primary" onClick={() => setCreating(true)} disabled={!connected}>
            New container
          </button>
        </div>
      </div>
      <ErrorBanner message={connected ? list.error : "Not connected to the EBI runtime."} onRetry={list.refresh} />
      <ErrorBanner message={actionError} />

      {rows.length === 0 && !list.loading && <Empty>{connected ? "No containers yet. Create one to get started." : ""}</Empty>}
      {rows.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Status</th>
              <th>Command</th>
              <th>Network</th>
              <th>Ports</th>
              <th>Created</th>
              <th className="right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td>
                  <a href={`#/containers/${c.id}`}>{c.name}</a>
                  <div className="muted mono">{c.id}</div>
                </td>
                <td>
                  <Badge status={c.status} />
                  {c.status === "exited" && c.exit_code !== undefined && <span className="muted"> code {c.exit_code}</span>}
                  {c.error && <div className="muted err-text" title={c.error}>{c.error.slice(0, 80)}</div>}
                </td>
                <td className="mono">{commandLine(c.command).slice(0, 60)}</td>
                <td>{c.network}{c.ip ? ` ${c.ip}` : ""}</td>
                <td className="mono">{(c.ports ?? []).join(", ") || "-"}</td>
                <td>{formatTime(c.created_at)}</td>
                <td className="right actions">
                  {c.status === "running" || c.status === "starting" ? (
                    <button className="btn btn-small" disabled={busy === c.id} onClick={() => act(c, "stop")}>
                      {busy === c.id ? "Stopping..." : "Stop"}
                    </button>
                  ) : (
                    <button className="btn btn-small" disabled={busy === c.id} onClick={() => act(c, "start")}>
                      {busy === c.id ? "Starting..." : "Start"}
                    </button>
                  )}
                  <button className="btn btn-small" onClick={() => go(`/containers/${c.id}`)}>
                    Inspect
                  </button>
                  <button className="btn btn-small" onClick={() => go(`/logs/${c.id}`)}>
                    Logs
                  </button>
                  <button className="btn btn-small btn-danger" disabled={busy === c.id} onClick={() => setDeleting(c)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {creating && (
        <CreateDialog
          settings={settings}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            list.refresh();
          }}
        />
      )}
      {deleting && (
        <Modal title={`Delete ${deleting.name}?`} onClose={() => setDeleting(undefined)}>
          <p>
            This removes the container and its writable layer. {deleting.status === "running" ? "It is running and will be stopped first." : ""} The root
            filesystem you provided is not touched.
          </p>
          <div className="row end">
            <button className="btn" onClick={() => setDeleting(undefined)}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={() => remove(deleting)} disabled={busy === deleting.id}>
              Delete
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function CreateDialog({ settings, onClose, onCreated }: { settings: Settings | undefined; onClose: () => void; onCreated: () => void }) {
  const d = settings?.defaults;
  const [name, setName] = useState("");
  const [rootfs, setRootfs] = useState("");
  const [command, setCommand] = useState("");
  const [env, setEnv] = useState("");
  const [cpus, setCpus] = useState(d?.cpus ?? "");
  const [memory, setMemory] = useState(d?.memory ?? "");
  const [pids, setPids] = useState(d?.pidsLimit ?? "");
  const [network, setNetwork] = useState<NetworkMode>(d?.network ?? "none");
  const [ports, setPorts] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [startNow, setStartNow] = useState(true);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    let req: CreateRequest;
    try {
      req = { rootfs: rootfs.trim(), command: splitCommand(command), network };
      if (name.trim()) req.name = name.trim();
      const envList = parseEnv(env);
      if (envList.length) req.env = envList;
      if (cpus.trim()) req.cpus = Number(cpus);
      if (memory.trim()) req.memory = memory.trim();
      if (pids.trim()) req.pids_limit = Number(pids);
      const portList = parsePorts(ports, d?.publishIp || "127.0.0.1");
      if (portList.length) req.ports = portList;
      if (req.cpus !== undefined && !(req.cpus > 0)) throw new Error("CPUs must be a positive number");
      if (req.pids_limit !== undefined && !(req.pids_limit > 0)) throw new Error("Process limit must be a positive number");
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    setSaving(true);
    try {
      const created = await api().createContainer(req);
      if (startNow) {
        try {
          await api().startContainer(created.id);
        } catch (err) {
          setError(`Created "${created.name}", but starting it failed: ${errorMessage(err)}`);
          setSaving(false);
          return;
        }
      }
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <Modal title="New container" onClose={onClose}>
      <form onSubmit={submit} className="form">
        <label>
          Name <span className="muted">(optional)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="web" autoFocus />
        </label>
        <label>
          Root filesystem (path inside WSL)
          <input value={rootfs} onChange={(e) => setRootfs(e.target.value)} placeholder="/home/you/rootfs/busybox" required />
        </label>
        <label>
          Command
          <input value={command} onChange={(e) => setCommand(e.target.value)} placeholder={'sh -c "echo hello; sleep 60"'} required className="mono" />
        </label>
        <label>
          Environment <span className="muted">(KEY=VALUE per line)</span>
          <textarea value={env} onChange={(e) => setEnv(e.target.value)} rows={2} className="mono" />
        </label>
        <div className="form-row">
          <label>
            CPUs
            <input value={cpus} onChange={(e) => setCpus(e.target.value)} placeholder="unlimited" inputMode="decimal" />
          </label>
          <label>
            Memory
            <input value={memory} onChange={(e) => setMemory(e.target.value)} placeholder="e.g. 128m" />
          </label>
          <label>
            Max processes
            <input value={pids} onChange={(e) => setPids(e.target.value)} placeholder="unlimited" inputMode="numeric" />
          </label>
        </div>
        <div className="form-row">
          <label>
            Network
            <select value={network} onChange={(e) => setNetwork(e.target.value as NetworkMode)}>
              <option value="none">none (isolated, loopback only)</option>
              <option value="bridge">bridge (needs a runtime started with --allow-root)</option>
              <option value="host">host (shares the host network)</option>
            </select>
          </label>
          <label>
            Publish ports <span className="muted">(hostport:containerport per line)</span>
            <textarea value={ports} onChange={(e) => setPorts(e.target.value)} rows={2} className="mono" disabled={network === "host"} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={startNow} onChange={(e) => setStartNow(e.target.checked)} /> Start after creating
        </label>
        <ErrorBanner message={error} />
        <div className="row end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "Creating..." : "Create"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
