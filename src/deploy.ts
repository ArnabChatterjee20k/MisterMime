import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { deployTarget } from "./providers/active/deploy";
import { harness } from "./providers/active/machine";

const ROOT = resolve(import.meta.dir, "..");
const BUILD = join(ROOT, "build");
export const EDGE = join(ROOT, "src/mcp/edge.ts");

const log = (...args: unknown[]) => console.log("[deploy]", ...args);

// The function bundle: the hub as one Node module, plus the built dashboard next to it.
export async function build(out = BUILD) {
  const bundle = join(out, "function");
  rmSync(out, { recursive: true, force: true });
  const hub = await Bun.build({
    entrypoints: [join(ROOT, "src/hub/function.ts")],
    outdir: bundle,
    naming: "main.js",
    target: "node",
    format: "esm",
    minify: true,
  });
  const ui = await Bun.build({ entrypoints: [join(ROOT, "src/hub/ui/index.html")], outdir: join(bundle, "ui"), minify: true });
  for (const result of [hub, ui]) {
    if (!result.success) throw new AggregateError(result.logs, "Build failed");
  }
  writeFileSync(join(bundle, "package.json"), JSON.stringify({ type: "module", main: "main.js" }));
  const archive = join(out, "function.tar.gz");
  const tar = spawnSync("tar", ["-czf", archive, "-C", bundle, "."], { encoding: "utf8" });
  if (tar.status !== 0) throw new Error(`tar failed: ${tar.stderr}`);
  return archive;
}

export async function deploy({ rotateKey = false } = {}) {
  const { host, setups } = deployTarget();
  log(host.label);
  const settings: Record<string, string> = {};
  for (const setup of setups) Object.assign(settings, await setup.prepare(log));

  const archive = await build();
  log("built the hub and dashboard");
  // One key for the machines on the bus. Kept across deploys so they keep working; rotating it cuts off
  // every other machine until it runs the new setup command from the dashboard.
  const saved = rotateKey ? null : harness.savedConfig()?.key;
  const key = saved ?? randomBytes(24).toString("base64url");
  // MIME_EDGE: where the MCP server lives here, so the dashboard's setup command works as-is on this machine.
  const hub = await host.publish(archive, { ...settings, MIME_KEY: key, MIME_EDGE: EDGE }, log);
  harness.register({ hub, key }, process.execPath, EDGE);
  return { hub, key };
}
