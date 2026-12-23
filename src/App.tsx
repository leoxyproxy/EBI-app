import { useEffect, useState } from "react";
import type { Settings } from "../shared/types";
import { api } from "./api";
import { useConnection, useHash } from "./hooks";
import { Containers } from "./pages/Containers";
import { Dashboard } from "./pages/Dashboard";
import { Details } from "./pages/Details";
import { Logs } from "./pages/Logs";
import { SettingsPage } from "./pages/Settings";

const NAV: [string, string][] = [
  ["/", "Dashboard"],
  ["/containers", "Containers"],
  ["/logs", "Logs"],
  ["/settings", "Settings"],
];

export function App() {
  const [hash, go] = useHash();
  const connection = useConnection();
  const [settings, setSettings] = useState<Settings>();

  useEffect(() => {
    api().getSettings().then(setSettings).catch(() => undefined);
  }, []);

  // Apply the theme: "system" leaves it to prefers-color-scheme.
  useEffect(() => {
    const root = document.documentElement;
    if (!settings || settings.theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", settings.theme);
  }, [settings]);

  const connected = connection.state === "connected";
  const [, section, arg] = hash.split("/");
  const current = "/" + (section ?? "");

  let page;
  if (current === "/containers" && arg) page = <Details id={arg} go={go} />;
  else if (current === "/containers") page = <Containers connected={connected} settings={settings} go={go} />;
  else if (current === "/logs") page = <Logs id={arg} connected={connected} go={go} />;
  else if (current === "/settings") page = <SettingsPage settings={settings} connection={connection} onSaved={setSettings} />;
  else page = <Dashboard connection={connection} go={go} />;

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <span className="brand-mark">えび</span>
          <span>EBI Desktop</span>
        </div>
        {NAV.map(([path, label]) => (
          <a key={path} href={`#${path}`} className={current === path ? "nav active" : "nav"} aria-current={current === path ? "page" : undefined}>
            {label}
          </a>
        ))}
        <div className="sidebar-foot">
          <span className={`dot dot-${connection.state}`} aria-hidden="true" />
          <span title={connection.error}>
            {connection.state === "connected" ? `EBI ${connection.hello?.version ?? ""}` : connection.state === "connecting" ? "Connecting..." : "Not connected"}
          </span>
        </div>
      </nav>
      <main className="content">{page}</main>
    </div>
  );
}
