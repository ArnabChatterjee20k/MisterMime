import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Runs `mime epic` as a person would, against scratch copies of everything it touches: HOME, a tmux
// server of its own, and a stand-in `claude` on PATH that records how it was launched.
const root = mkdtempSync(join(tmpdir(), "mime-cli-"));
const bin = join(root, "bin");
const launches = join(root, "launches");
const repo = join(root, "repo");
for (const dir of [bin, launches, repo]) mkdirSync(dir, { recursive: true });
writeFileSync(
  join(bin, "claude"),
  `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.351 (Claude Code)"; exit 0; fi
{ echo "cwd=$PWD"; for arg in "$@"; do echo "arg=$arg"; done; env | grep '^MIME_' | sort; } > "${launches}/.$MIME_AGENT"
mv "${launches}/.$MIME_AGENT" "${launches}/$MIME_AGENT"
exec sleep 300
`,
);
chmodSync(join(bin, "claude"), 0o755);

// A test run inside an epic tab inherits that tab's identity; none of it may reach `mime` here.
const inherited = Object.entries(process.env).filter(([key]) => !key.startsWith("MIME_") && key !== "TMUX_PANE" && key !== "TMUX");
const env: Record<string, string> = {
  ...(Object.fromEntries(inherited) as Record<string, string>),
  HOME: join(root, "home"),
  TMUX_TMPDIR: mkdtempSync(join(tmpdir(), "mime-tmux-")),
  PATH: `${bin}:${process.env.PATH}`,
  MIME_HUB: "http://127.0.0.1:9",
  MIME_KEY: "test",
};

const CLI = resolve(import.meta.dir, "cli.ts");
const mime = (...args: string[]) => {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env });
  return { code: result.status, out: result.stdout + result.stderr };
};
const tmux = (...args: string[]) => spawnSync("tmux", args, { encoding: "utf8", env }).stdout.trim();
const tabs = (epic: string) => tmux("list-windows", "-t", `=mime-${epic}`, "-F", "#{window_name}").split("\n").filter(Boolean);
const state = (epic: string) => JSON.parse(readFileSync(join(env.HOME!, ".mime", "epics", `${epic}.json`), "utf8"));
const launched = async (agent: string) => {
  const file = join(launches, agent);
  for (let i = 0; i < 100 && !existsSync(file); i++) await Bun.sleep(50);
  return readFileSync(file, "utf8");
};

afterAll(() => {
  spawnSync("tmux", ["kill-server"], { env });
});

test("mime epic opens the epic's terminal with its coordinator on the board", async () => {
  const opened = mime("epic", "waf", "--repo", repo, "--board", "https://github.com/orgs/acme/projects/8", "--detach");
  expect(opened.code).toBe(0);
  expect(opened.out).toContain('Opened epic "waf"');

  expect(tabs("waf")).toEqual(["coordinator"]);
  const launch = await launched("waf-coordinator");
  expect(launch).toContain(`cwd=${repo}`);
  expect(launch).toContain("arg=/mime:epic-coordinator https://github.com/orgs/acme/projects/8");
  expect(launch).not.toContain("arg=-w");
  expect(launch).toContain("MIME_ROLE=coordinator");
  expect(launch).toContain("MIME_DELIVERY=tmux");
  expect(state("waf")).toMatchObject({ epic: "waf", repo, board: "https://github.com/orgs/acme/projects/8", delivery: "tmux", workers: {} });
});

test("mime epic on an open epic opens no second coordinator", () => {
  expect(mime("epic", "waf", "--detach").code).toBe(0);
  expect(tabs("waf")).toEqual(["coordinator"]);
});

test("mime epic list shows open epics with their board", () => {
  const listed = mime("epic", "list");
  expect(listed.code).toBe(0);
  expect(listed.out).toContain("waf");
  expect(listed.out).toContain("1 tabs  https://github.com/orgs/acme/projects/8");
});

test("mime epic stop closes the terminal, and starting again resumes the saved board and workers", async () => {
  const saved = state("waf");
  saved.workers.w1 = { agent: "waf-w1", issue: "https://github.com/acme/api/issues/1", worktree: "waf-w1", startedAt: "2026-12-17T00:00:00.000Z" };
  writeFileSync(join(env.HOME!, ".mime", "epics", "waf.json"), JSON.stringify(saved));

  expect(mime("epic", "stop", "waf").code).toBe(0);
  expect(mime("epic", "list").out).toContain("No epics open");

  // Started from elsewhere, without flags: the repo, board and workers come from the saved state.
  const resumed = spawnSync(process.execPath, [CLI, "epic", "waf", "--detach"], { encoding: "utf8", env, cwd: tmpdir() });
  expect(resumed.stdout).toContain("resumed from saved state");
  expect(tabs("waf")).toEqual(["coordinator"]);
  expect(state("waf")).toMatchObject({ repo, board: "https://github.com/orgs/acme/projects/8", workers: { w1: { agent: "waf-w1" } } });
});

test("--delivery channel is passed to the sessions an epic starts", async () => {
  expect(mime("epic", "chan", "--repo", repo, "--delivery", "channel", "--detach").code).toBe(0);
  expect(await launched("chan-coordinator")).toContain("MIME_DELIVERY=channel");
  expect(state("chan").delivery).toBe("channel");
});

test("bad names and flags are refused before anything opens", () => {
  const badDelivery = mime("epic", "x1", "--delivery", "carrier-pigeon", "--detach");
  expect(badDelivery.code).toBe(1);
  expect(badDelivery.out).toContain("--delivery must be tmux or channel");

  const badName = mime("epic", "Has Space", "--detach");
  expect(badName.code).toBe(1);
  expect(badName.out).toContain("Invalid epic name");

  expect(tmux("list-sessions", "-F", "#{session_name}").split("\n")).not.toContain("mime-x1");
  expect(existsSync(join(env.HOME!, ".mime", "epics", "x1.json"))).toBe(false);
});
