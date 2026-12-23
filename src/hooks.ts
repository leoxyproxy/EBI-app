import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectionStatus, ContainerInfo } from "../shared/types";
import { api } from "./api";
import { cpuPercent, errorMessage } from "./format";

export interface Polled<T> {
  data: T | undefined;
  error: string | undefined;
  loading: boolean;
  refresh: () => void;
}

/** Call fn now and every ms while mounted. Errors are kept, not hidden. */
export function usePoll<T>(fn: () => Promise<T>, ms: number, deps: unknown[] = []): Polled<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const tick = useRef(0);

  const run = useCallback(async () => {
    const mine = ++tick.current;
    try {
      const v = await fnRef.current();
      if (mine === tick.current) {
        setData(v);
        setError(undefined);
      }
    } catch (e) {
      if (mine === tick.current) setError(errorMessage(e));
    } finally {
      if (mine === tick.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    setData(undefined);
    setError(undefined);
    run();
    const t = setInterval(run, ms);
    return () => {
      clearInterval(t);
      tick.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, run, ...deps]);

  return { data, error, loading, refresh: run };
}

export function useConnection(): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>({ state: "connecting" });
  useEffect(() => {
    let alive = true;
    api().connection().then((s) => alive && setStatus(s)).catch(() => undefined);
    const off = api().onConnection((s) => alive && setStatus(s));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return status;
}

export function useHash(): [string, (h: string) => void] {
  const read = () => window.location.hash.replace(/^#/, "") || "/";
  const [hash, setHash] = useState(read);
  useEffect(() => {
    const on = () => setHash(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return [hash, (h) => (window.location.hash = h)];
}

export interface LiveStats {
  available: boolean;
  reason?: string;
  cpu?: number;
  memory?: number;
  peak?: number;
  pids?: number;
  oomKills?: number;
}

/** Poll statistics of the given running containers and derive CPU percentages. */
export function useLiveStats(containers: ContainerInfo[] | undefined, ms = 2000): Map<string, LiveStats> {
  const [map, setMap] = useState<Map<string, LiveStats>>(new Map());
  const prev = useRef(new Map<string, { usec: number; at: number }>());
  const ids = (containers ?? []).filter((c) => c.status === "running").map((c) => c.id).sort().join(",");
  useEffect(() => {
    let alive = true;
    const list = ids ? ids.split(",") : [];
    const run = async () => {
      const next = new Map<string, LiveStats>();
      await Promise.all(
        list.map(async (id) => {
          try {
            const r = await api().containerStats(id);
            if (!r.available || !r.stats) {
              next.set(id, { available: false, reason: r.reason });
              return;
            }
            const at = Date.parse(r.time);
            const p = prev.current.get(id);
            prev.current.set(id, { usec: r.stats.cpu_usage_usec, at });
            next.set(id, {
              available: true,
              cpu: p ? cpuPercent(p.usec, r.stats.cpu_usage_usec, at - p.at) : undefined,
              memory: r.stats.memory_current_bytes,
              peak: r.stats.memory_peak_bytes,
              pids: r.stats.pids_current,
              oomKills: r.stats.oom_kills,
            });
          } catch (e) {
            next.set(id, { available: false, reason: errorMessage(e) });
          }
        }),
      );
      if (alive) setMap(next);
    };
    run();
    const t = setInterval(run, ms);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [ids, ms]);
  return map;
}
