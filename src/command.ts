/** Split a command line into arguments: whitespace separates, quotes group, backslash escapes. */
export function splitCommand(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let started = false;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < text.length && (text[i + 1] === '"' || text[i + 1] === "\\")) cur += text[++i];
      else cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      started = true;
    } else if (c === "\\" && i + 1 < text.length) {
      cur += text[++i];
      started = true;
    } else if (/\s/.test(c)) {
      if (started) {
        out.push(cur);
        cur = "";
        started = false;
      }
    } else {
      cur += c;
      started = true;
    }
  }
  if (quote) throw new Error(`unterminated ${quote} quote in the command`);
  if (started) out.push(cur);
  return out;
}

/** One KEY=VALUE per non-empty line. */
export function parseEnv(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      if (!/^[A-Za-z_][A-Za-z0-9_]*=/.test(l)) throw new Error(`"${l}" is not KEY=VALUE`);
      return l;
    });
}

/** One port per line; "8080:80" gets the default host address in front. */
export function parsePorts(text: string, defaultIp: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/^\d+:\d+(\/tcp)?$/i.test(l) ? `${defaultIp}:${l}` : l));
}
