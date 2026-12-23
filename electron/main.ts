import { app, BrowserWindow, Menu, ipcMain, session } from "electron";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONNECTION_EVENT } from "../shared/channels";
import { registerIpc } from "./ipc";
import { RuntimeClient } from "./runtime-client";
import { loadSettings, saveSettings } from "./settings";
import { CSP, isAllowedNavigation, webPreferences } from "./security";
import { buildTransport, listDistros } from "./transport";

const rendererDir = join(__dirname, "..", "..", "dist");
const settingsFile = () => join(app.getPath("userData"), "settings.json");
let settings = loadSettings("");

const client = new RuntimeClient({ getTransport: () => buildTransport(settings) });

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: "EBI Desktop",
    show: false,
    webPreferences: webPreferences(join(__dirname, "preload.js")),
  });
  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e, url) => {
    if (!isAllowedNavigation(url, rendererDir)) e.preventDefault();
  });
  win.loadFile(join(rendererDir, "index.html"));
  return win;
}

app.on("web-contents-created", (_e, contents) => {
  contents.on("will-attach-webview", (e) => e.preventDefault());
});

const lock = app.requestSingleInstanceLock();
if (!lock) {
  app.quit();
} else {
  app.whenReady().then(async () => {
    if (process.env.EBI_DESKTOP_USER_DATA) app.setPath("userData", process.env.EBI_DESKTOP_USER_DATA);
    settings = loadSettings(settingsFile());
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
      cb({ responseHeaders: { ...details.responseHeaders, "Content-Security-Policy": [CSP] } });
    });
    if (app.isPackaged || !process.env.EBI_DESKTOP_DEV) Menu.setApplicationMenu(null);

    registerIpc({
      ipcMain,
      client,
      getSettings: () => settings,
      setSettings: (s) => {
        settings = s;
        saveSettings(settingsFile(), s);
        return s;
      },
      listDistros: () => listDistros(),
      isTrusted: (event) => {
        const url = (event as { senderFrame?: { url?: string } }).senderFrame?.url ?? "";
        return isAllowedNavigation(url, rendererDir);
      },
    });
    client.on("status", (s) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send(CONNECTION_EVENT, s);
    });

    const win = createWindow();
    if (process.env.EBI_DESKTOP_SCREENSHOT_DIR) await screenshots(win, process.env.EBI_DESKTOP_SCREENSHOT_DIR);
  });

  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => client.close());
}

// Development aid (never set in normal use): save a screenshot of each page and quit.
async function screenshots(win: BrowserWindow, dir: string) {
  const pages = (process.env.EBI_DESKTOP_SCREENSHOT_PAGES ?? "/,/containers,/settings").split(",");
  await new Promise<void>((r) => win.webContents.once("did-finish-load", () => r()));
  for (const [i, p] of pages.entries()) {
    await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify("#" + p)}`);
    await new Promise((r) => setTimeout(r, Number(process.env.EBI_DESKTOP_SCREENSHOT_WAIT ?? 4000)));
    const img = await win.webContents.capturePage();
    writeFileSync(join(dir, `${String(i).padStart(2, "0")}-${p.replace(/[^A-Za-z0-9]+/g, "_") || "home"}.png`), img.toPNG());
  }
  app.quit();
}
