import type { EbiApi } from "../shared/ebi-api";

/** window.ebi, provided by the preload script. */
export function api(): EbiApi {
  if (!window.ebi) throw new Error("The preload bridge is missing: this page must run inside EBI Desktop.");
  return window.ebi;
}
