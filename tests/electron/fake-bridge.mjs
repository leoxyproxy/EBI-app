// A stand-in for `ebi bridge` used by the runtime-client tests. MODE selects a behaviour.
import { createInterface } from "node:readline";

const mode = process.env.MODE ?? "normal";
const hello = { hello: "ebi-api", protocol: 1, version: "fake", pid: process.pid };
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");

if (mode === "silent") setInterval(() => {}, 1000);
else {
  if (mode === "noise") {
    process.stdout.write("Welcome to Ubuntu\nlast login: yesterday\n\n");
  }
  if (mode === "badmagic") out({ hello: "something-else", protocol: 1 });
  else if (mode === "badproto") out({ ...hello, protocol: 99 });
  else if (mode === "garbage") for (let i = 0; i < 50; i++) process.stdout.write("not json " + i + "\n");
  else if (mode === "stderr-exit") {
    process.stderr.write("wsl: There is no distribution with the supplied name.\n");
    process.exit(1);
  } else out(hello);

  createInterface({ input: process.stdin }).on("line", (line) => {
    const req = JSON.parse(line);
    const id = req.id;
    switch (req.method) {
      case "echo":
        return out({ id, result: req.params ?? null });
      case "fail":
        return out({ id, error: { code: "conflict", message: "nope" } });
      case "slow":
        return void setTimeout(() => out({ id, result: "slow-done" }), 300);
      case "never":
        return;
      case "die":
        return process.exit(3);
      default:
        return out({ id, error: { code: "method_not_found", message: "unknown method " + req.method } });
    }
  });
}
