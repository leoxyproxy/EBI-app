import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Web preferences for the single application window. */
export function webPreferences(preloadPath: string) {
  return {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    experimentalFeatures: false,
    enableBlinkFeatures: "",
    spellcheck: false,
  } as const;
}

/** The renderer needs no network at all: every call goes through IPC. */
export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** Only the app's own index.html may be loaded in the window. */
export function isAllowedNavigation(url: string, rendererDir: string): boolean {
  const index = pathToFileURL(join(rendererDir, "index.html")).href;
  try {
    const u = new URL(url);
    return u.protocol === "file:" && u.href.split("#")[0] === index;
  } catch {
    return false;
  }
}
