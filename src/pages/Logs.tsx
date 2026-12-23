import { useEffect, useMemo, useRef, useState } from "react";
import type { ContainerInfo, LogEntry } from "../../shared/types";
import { api } from "../api";
import { Empty, ErrorBanner } from "../components/ui";
import { errorMessage } from "../format";
import { usePoll } from "../hooks";

const MAX_LINES = 5000;

export function Logs({ id, connected, go }: { id: string | undefined; connected: boolean; go: (h: string) => void }) {
  const list = usePoll<ContainerInfo[]>(() => api().listContainers(), 3000, [connected]);
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const [follow, setFollow] = useState(true);
  const [filter, setFilter] = useState("");
  const [tail, setTail] = useState(500);
  const [stamps, setStamps] = useState(true);
  const [streams, setStreams] = useState<"all" | "out" | "err">("all");
  const box = useRef<HTMLDivElement>(null);

  // Follow the log of the selected container: an initial tail, then incremental
  // reads from the server's byte offset.
  useEffect(() => {
    setEntries([]);
    setError(undefined);
    if (!id || !connected) return;
    let alive = true;
    let offset = 0;
    let timer: ReturnType<typeof setTimeout>;
    let first = true;
    const step = async () => {
      try {
        const p = await api().containerLogs(first ? { id, tail } : { id, offset });
        if (!alive) return;
        first = false;
        offset = p.next_offset;
        setRunning(p.running);
        setError(undefined);
        if (p.entries.length) setEntries((prev) => [...prev, ...p.entries].slice(-MAX_LINES));
        timer = setTimeout(step, p.running ? 800 : 2500);
      } catch (e) {
        if (!alive) return;
        setError(errorMessage(e));
        timer = setTimeout(step, 3000);
      }
    };
    step();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id, connected, tail]);

  const shown = useMemo(() => {
    const q = filter.toLowerCase();
    return entries.filter((e) => (streams === "all" || e.stream === streams) && (!q || e.message.toLowerCase().includes(q)));
  }, [entries, filter, streams]);

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [shown, follow]);

  const selected = (list.data ?? []).find((c) => c.id === id || c.name === id);
  return (
    <div className="page logs-page">
      <div className="page-head">
        <h1>Logs</h1>
        <div className="row">
          <select value={selected?.id ?? ""} onChange={(e) => go(e.target.value ? `/logs/${e.target.value}` : "/logs")} aria-label="Container">
            <option value="">Select a container...</option>
            {(list.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.status})
              </option>
            ))}
          </select>
        </div>
      </div>
      <ErrorBanner message={connected ? list.error : "Not connected to the EBI runtime."} />
      {!id && <Empty>Choose a container to see its output.</Empty>}
      {id && (
        <>
          <div className="toolbar">
            <input type="search" placeholder="Filter lines..." value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter" />
            <select value={streams} onChange={(e) => setStreams(e.target.value as typeof streams)} aria-label="Streams">
              <option value="all">stdout + stderr</option>
              <option value="out">stdout only</option>
              <option value="err">stderr only</option>
            </select>
            <select value={tail} onChange={(e) => setTail(Number(e.target.value))} aria-label="Initial lines">
              <option value={100}>last 100</option>
              <option value={500}>last 500</option>
              <option value={2000}>last 2000</option>
            </select>
            <label className="check">
              <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
            </label>
            <label className="check">
              <input type="checkbox" checked={stamps} onChange={(e) => setStamps(e.target.checked)} /> Timestamps
            </label>
            <button className="btn btn-small" onClick={() => { setFollow(false); if (box.current) box.current.scrollTop = 0; }}>
              Top
            </button>
            <button className="btn btn-small" onClick={() => { setFollow(true); if (box.current) box.current.scrollTop = box.current.scrollHeight; }}>
              Bottom
            </button>
            <button className="btn btn-small" onClick={() => setEntries([])}>
              Clear view
            </button>
            <span className="muted">{running ? "live" : "stopped"} - {shown.length}/{entries.length} lines</span>
          </div>
          <ErrorBanner message={error} />
          <div className="log-box mono" ref={box} role="log" aria-live="off">
            {shown.length === 0 && <div className="muted">{entries.length === 0 ? "No output yet." : "No line matches the filter."}</div>}
            {shown.map((e, i) => (
              <div key={i} className={`log-line log-${e.stream}`}>
                {stamps && <span className="log-time">{new Date(e.time).toLocaleTimeString()}</span>}
                <span className="log-text">{e.message}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
