import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// The hub's address and the bus key live in one place: the `mister-mime` MCP server's env in Claude
// Code's user config. Sessions get them as env vars; the CLI reads the same entry. Edit them there.
export type MimeConfig = { hub: string; key: string };

export const SERVER = "mister-mime";

export function readConfig(): MimeConfig | null {
  try {
    const settings = JSON.parse(readFileSync(join(homedir(), ".claude.json"), "utf8"));
    const env = settings.mcpServers?.[SERVER]?.env ?? {};
    return env.MIME_HUB && env.MIME_KEY ? { hub: env.MIME_HUB, key: env.MIME_KEY } : null;
  } catch {
    return null;
  }
}

export function hubConfig(): MimeConfig {
  const saved = readConfig();
  const hub = process.env.MIME_HUB ?? saved?.hub;
  const key = process.env.MIME_KEY ?? saved?.key;
  if (!hub || !key) throw new Error("MisterMime isn't set up here. Deploy with `bun run mime deploy`, or run the setup command from the dashboard.");
  return { hub: hub.replace(/\/$/, ""), key };
}

export function mcpAddArgs({ hub, key }: MimeConfig, bun: string, edge: string) {
  return ["mcp", "add", "--scope", "user", SERVER, "-e", `MIME_HUB=${hub}`, "-e", `MIME_KEY=${key}`, "--", bun, edge];
}

// Registers the MCP server for every Claude Code session on this machine, replacing any earlier entry.
export function registerMcp(config: MimeConfig, bun: string, edge: string) {
  spawnSync("claude", ["mcp", "remove", "--scope", "user", SERVER], { encoding: "utf8" });
  const added = spawnSync("claude", mcpAddArgs(config, bun, edge), { encoding: "utf8" });
  if (added.error) throw new Error("Could not run `claude`. Is Claude Code installed and on your PATH?");
  if (added.status !== 0) throw new Error(added.stderr || added.stdout || "claude mcp add failed");
}
