import { useEffect, useState } from "react";
import type { ConnectionStatus, NetworkMode, Settings as S } from "../../shared/types";
import { api } from "../api";
import { Card, Empty, ErrorBanner } from "../components/ui";
import { errorMessage } from "../format";
import { usePoll } from "../hooks";

export function SettingsPage({ settings, connection, onSaved }: { settings: S | undefined; connection: ConnectionStatus; onSaved: (s: S) => void }) {
  const [draft, setDraft] = useState<S | undefined>(settings);
  const [distros, setDistros] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const connected = connection.state === "connected";
  const features = usePoll(() => api().runtimeFeatures(), 60000, [connected]);

  useEffect(() => setDraft(settings), [settings]);
  const refreshDistros = () => api().listDistros().then(setDistros).catch(() => setDistros([]));
  useEffect(() => {
    refreshDistros();
  }, []);

  if (!draft) return <div className="page"><h1>Settings</h1><Empty>Loading...</Empty></div>;
  const set = (patch: Partial<S>) => setDraft({ ...draft, ...patch });
  const setDef = (patch: Partial<S["defaults"]>) => setDraft({ ...draft, defaults: { ...draft.defaults, ...patch } });

  const save = async (test: boolean) => {
    setBusy(true);
    setMsg(undefined);
    try {
      const saved = await api().saveSettings(draft);
      onSaved(saved);
      if (test) {
        const st = await api().testConnection();
        setMsg(st.state === "connected" ? { ok: true, text: `Connected: EBI ${st.hello?.version}, protocol ${st.hello?.protocol}, server pid ${st.hello?.pid}.` } : { ok: false, text: st.error ?? "Could not connect." });
      } else setMsg({ ok: true, text: "Settings saved." });
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const options = [...new Set([...distros, draft.distro])];
  return (
    <div className="page">
      <h1>Settings</h1>

      <Card title="Runtime connection">
        <p className="note">
          EBI Desktop talks to the EBI runtime inside WSL2 through <span className="mono">wsl.exe --exec ebi bridge</span>. Nothing listens on the network.
          Current state: <strong>{connection.state}</strong>
          {connection.error ? ` - ${connection.error}` : ""}.
        </p>
        <div className="form">
          <div className="form-row">
            <label>
              WSL distribution
              <select value={draft.distro} onChange={(e) => set({ distro: e.target.value })}>
                {options.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label>
              Path of the ebi binary inside WSL
              <input value={draft.ebiPath} onChange={(e) => set({ ebiPath: e.target.value })} className="mono" />
            </label>
            <label>
              Data directory <span className="muted">(empty = default)</span>
              <input value={draft.dataDir} onChange={(e) => set({ dataDir: e.target.value })} className="mono" placeholder="~/.local/share/ebi" />
            </label>
          </div>
          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={() => save(true)}>
              Save and test connection
            </button>
            <button className="btn" disabled={busy} onClick={refreshDistros}>
              Refresh distributions
            </button>
            {msg && <span className={msg.ok ? "ok-text" : "err-text"} role="status">{msg.text}</span>}
          </div>
        </div>
      </Card>

      <Card title="Defaults for new containers">
        <p className="note">Stored in this app and pre-filled in the New container form. They are not runtime-wide limits.</p>
        <div className="form">
          <div className="form-row">
            <label>
              CPUs
              <input value={draft.defaults.cpus} onChange={(e) => setDef({ cpus: e.target.value })} placeholder="unlimited" />
            </label>
            <label>
              Memory
              <input value={draft.defaults.memory} onChange={(e) => setDef({ memory: e.target.value })} placeholder="e.g. 256m" />
            </label>
            <label>
              Max processes
              <input value={draft.defaults.pidsLimit} onChange={(e) => setDef({ pidsLimit: e.target.value })} placeholder="unlimited" />
            </label>
          </div>
          <div className="form-row">
            <label>
              Network
              <select value={draft.defaults.network} onChange={(e) => setDef({ network: e.target.value as NetworkMode })}>
                <option value="none">none (isolated)</option>
                <option value="bridge">bridge</option>
                <option value="host">host</option>
              </select>
            </label>
            <label>
              Address for published ports
              <input value={draft.defaults.publishIp} onChange={(e) => setDef({ publishIp: e.target.value })} className="mono" />
            </label>
            <label>
              Theme
              <select value={draft.theme} onChange={(e) => set({ theme: e.target.value as S["theme"] })}>
                <option value="system">follow system</option>
                <option value="light">light</option>
                <option value="dark">dark</option>
              </select>
            </label>
          </div>
          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={() => save(false)}>
              Save
            </button>
          </div>
        </div>
      </Card>

      <Card title="Runtime status" actions={<button className="btn btn-small" onClick={features.refresh} disabled={!connected}>Re-check</button>}>
        {!connected && <Empty>Connect to the runtime to check which kernel features work.</Empty>}
        <ErrorBanner message={connected ? features.error : undefined} />
        {connected && features.data && (
          <>
            <p className="note">
              Kernel {features.data.environment.kernel}{features.data.environment.wsl ? " (WSL)" : ""}, running as uid {features.data.environment.euid}, data directory on {features.data.environment.data_dir_fs}.
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>State</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {features.data.features.map((f) => (
                  <tr key={f.name}>
                    <td className="mono">{f.name}</td>
                    <td><span className={`pill pill-${f.state}`}>{f.state}</span></td>
                    <td>
                      {f.reason}
                      {f.state !== "supported" && f.remediation && <div className="muted">Fix: {f.remediation}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Card>
    </div>
  );
}
