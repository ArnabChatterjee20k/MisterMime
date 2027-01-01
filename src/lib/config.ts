import type { BusConfig } from "../core/harness";
import { harness } from "../providers/active/machine";

// The bus this machine is on: from the environment inside a session, else what the harness saved.
export function hubConfig(): BusConfig {
  const saved = harness.savedConfig();
  const hub = process.env.MIME_HUB ?? saved?.hub;
  const key = process.env.MIME_KEY ?? saved?.key;
  if (!hub || !key) throw new Error("MisterMime isn't set up here. Deploy with `bun run mime deploy`, or run the setup command from the dashboard.");
  return { hub: hub.replace(/\/$/, ""), key };
}
