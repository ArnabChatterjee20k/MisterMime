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

// Runs the `claude` CLI. On Windows it may be claude.exe (native installer) or claude.cmd (npm), and a
// .cmd can't be spawned without a shell, so fall back to cmd.exe with the arguments quoted.
export function runClaude(args: string[]) {
  const direct = spawnSync("claude", args, { encoding: "utf8" });
  if (!direct.error || process.platform !== "win32") return direct;
  const quoted = args.map((arg) => (/[\s"&|<>^%]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg));
  return spawnSync("claude", quoted, { encoding: "utf8", shell: true });
}

// Registers the MCP server for every Claude Code session on this machine, replacing any earlier entry.
export function registerMcp(config: MimeConfig, bun: string, edge: string) {
  runClaude(["mcp", "remove", "--scope", "user", SERVER]);
  const added = runClaude(mcpAddArgs(config, bun, edge));
  if (added.error) throw new Error("Could not run `claude`. Is Claude Code installed and on your PATH?");
  if (added.status !== 0) throw new Error(added.stderr || added.stdout || "claude mcp add failed");
}
