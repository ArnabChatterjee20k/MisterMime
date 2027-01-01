import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { BusConfig } from "../../core/harness";
import { SERVER } from "./about";

// The `claude` command: its version, and MisterMime's entry among its MCP servers.

// Channels need Claude Code 2.1.224 or newer.
const MIN_VERSION = [2, 1, 224] as const;

// Runs the `claude` CLI. On Windows it may be claude.exe (native installer) or claude.cmd (npm), and a
// .cmd can't be spawned without a shell, so fall back to cmd.exe with the arguments quoted.
function runClaude(args: string[]) {
  const direct = spawnSync("claude", args, { encoding: "utf8" });
  if (!direct.error || process.platform !== "win32") return direct;
  const quoted = args.map((arg) => (/[\s"&|<>^%]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg));
  return spawnSync("claude", quoted, { encoding: "utf8", shell: true });
}

export function checkVersion() {
  const result = runClaude(["--version"]);
  if (result.error || result.status !== 0) throw new Error("Could not run `claude`. Install Claude Code and make sure it is on your PATH.");
  const version = (result.stdout.match(/(\d+)\.(\d+)\.(\d+)/) ?? []).slice(1).map(Number);
  if (version.length !== 3) return;
  const [major, minor, patch] = version as [number, number, number];
  const [wantMajor, wantMinor, wantPatch] = MIN_VERSION;
  const tooOld = major !== wantMajor ? major < wantMajor : minor !== wantMinor ? minor < wantMinor : patch < wantPatch;
  if (tooOld) throw new Error(`Claude Code ${version.join(".")} is too old for MisterMime. Run \`claude update\` (needs ${MIN_VERSION.join(".")}+).`);
}

// The hub's address and the bus key live in one place: the MCP server's env in Claude Code's user config.
// Sessions get them as env vars; the CLI reads the same entry. Edit them there.
export function savedConfig(): BusConfig | null {
  try {
    const settings = JSON.parse(readFileSync(join(homedir(), ".claude.json"), "utf8"));
    const env = settings.mcpServers?.[SERVER]?.env ?? {};
    return env.MIME_HUB && env.MIME_KEY ? { hub: env.MIME_HUB, key: env.MIME_KEY } : null;
  } catch {
    return null;
  }
}

export function register({ hub, key }: BusConfig, runtime: string, edge: string) {
  unregister();
  const added = runClaude(["mcp", "add", "--scope", "user", SERVER, "-e", `MIME_HUB=${hub}`, "-e", `MIME_KEY=${key}`, "--", runtime, edge]);
  if (added.error) throw new Error("Could not run `claude`. Is Claude Code installed and on your PATH?");
  if (added.status !== 0) throw new Error(added.stderr || added.stdout || "claude mcp add failed");
}

export const unregister = () => runClaude(["mcp", "remove", "--scope", "user", SERVER]).status === 0;
