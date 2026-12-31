import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Runs `mime epic` as a person would, against scratch copies of everything it touches: HOME, a tmux
// server of its own, and a stand-in `claude` on PATH that records how it was launched.
const root = realpathSync(mkdtempSync(join(tmpdir(), "mime-cli-")));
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
  CLAUDE_CONFIG_DIR: join(root, "claude"),
};

const CLI = resolve(import.meta.dir, "cli.ts");
// Run from the repo, as a person would: the epic works where it is opened.
const mime = (...args: string[]) => {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env, cwd: repo });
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

test("mime epic opens the epic's terminal here, with its coordinator on the board", async () => {
  const opened = mime("epic", "--name", "waf", "--board", "https://github.com/orgs/acme/projects/8", "--detach");
  expect(opened.code).toBe(0);
  expect(opened.out).toContain('Opened epic "waf"');

  expect(tabs("waf")).toEqual(["coordinator"]);
  const launch = await launched("waf-coordinator");
  expect(launch).toContain(`cwd=${repo}`);
  expect(launch).toContain("arg=/mime:epic-coordinator https://github.com/orgs/acme/projects/8");
  expect(launch).not.toContain("arg=-w");
  expect(launch).toContain("MIME_ROLE=coordinator");
  expect(launch).toContain("MIME_DELIVERY=tmux");
  expect(state("waf")).toMatchObject({ epic: "waf", repo, named: true, board: "https://github.com/orgs/acme/projects/8", delivery: "tmux", workers: {} });
});

test("mime epic on an open epic opens no second coordinator", () => {
  expect(mime("epic", "--name", "waf", "--detach").code).toBe(0);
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
  const resumed = spawnSync(process.execPath, [CLI, "epic", "--name", "waf", "--detach"], { encoding: "utf8", env, cwd: tmpdir() });
  expect(resumed.stdout).toContain("resumed from saved state");
  expect(tabs("waf")).toEqual(["coordinator"]);
  expect(state("waf")).toMatchObject({ repo, board: "https://github.com/orgs/acme/projects/8", workers: { w1: { agent: "waf-w1" } } });
});

test("--max-workers is saved, can change on an open epic, and survives a restart with the rest of the state", () => {
  expect(mime("epic", "--name", "waf", "--max-workers", "5", "--detach").out).toContain("may now run 5 workers");
  const saved = state("waf");
  expect(saved.maxWorkers).toBe(5);
  saved.closed = [{ name: "w0", agent: "waf-w0", startedAt: "2026-12-17T00:00:00.000Z", closedAt: "2026-12-17T01:00:00.000Z" }];
  writeFileSync(join(env.HOME!, ".mime", "epics", "waf.json"), JSON.stringify(saved));

  expect(mime("epic", "stop", "waf").code).toBe(0);
  expect(mime("epic", "--name", "waf", "--detach").code).toBe(0);
  expect(state("waf")).toMatchObject({ maxWorkers: 5, closed: [{ name: "w0" }] });
  expect(state("waf").coordinatorSessions.length).toBe(saved.coordinatorSessions.length + 1);

  expect(mime("epic", "--name", "waf", "--max-workers", "0", "--detach").code).toBe(1);
  expect(state("waf").maxWorkers).toBe(5);
});

test("restart brings the coordinator back in place, with its role and conversation, and leaves workers running", async () => {
  expect(mime("epic", "--name", "again", "--detach").code).toBe(0);
  const first = await launched("again-coordinator");
  const [session] = state("again").coordinatorSessions;
  expect(first).toContain(`arg=--session-id\narg=${session}`);
  tmux("new-window", "-d", "-t", "=mime-again:", "-n", "w1", "sleep 300");
  const saved = state("again");
  saved.workers.w1 = { agent: "again-w1", startedAt: "2026-12-17T00:00:00.000Z" };
  writeFileSync(join(env.HOME!, ".mime", "epics", "again.json"), JSON.stringify(saved));
  const relaunched = async (...args: string[]) => {
    rmSync(join(launches, "again-coordinator"));
    const result = mime(...args);
    expect(result.code).toBe(0);
    return { out: result.out, launch: await launched("again-coordinator") };
  };

  // Without a transcript there is nothing to resume, so it starts over under a new session.
  const over = await relaunched("epic", "restart", "again", "--detach");
  expect(over.launch).not.toContain("arg=--resume");
  const latest = state("again").coordinatorSessions.at(-1);
  expect(latest).not.toBe(session);

  mkdirSync(join(env.CLAUDE_CONFIG_DIR!, "projects", "-repo"), { recursive: true });
  writeFileSync(join(env.CLAUDE_CONFIG_DIR!, "projects", "-repo", `${latest}.jsonl`), "{}\n");
  const { out, launch } = await relaunched("epic", "restart", "again", "--detach");
  expect(out).toContain("its conversation continues");
  expect(launch).toContain(`arg=--resume\narg=${latest}`);
  expect(launch).toContain("MIME_ROLE=coordinator");
  expect(launch).toContain("MIME_EPIC=again");
  expect(tabs("again")).toEqual(["coordinator", "w1"]);
  expect(state("again").coordinatorSessions.at(-1)).toBe(latest);

  // A coordinator that exited comes back when the epic is opened again; --fresh starts a new conversation.
  tmux("send-keys", "-t", "=mime-again:=coordinator", "C-c");
  for (let i = 0; i < 100 && tmux("list-panes", "-t", "=mime-again:=coordinator", "-F", "#{pane_dead}") !== "1"; i++) await Bun.sleep(50);
  const fresh = await relaunched("epic", "--name", "again", "--fresh", "--detach");
  expect(fresh.launch).not.toContain("arg=--resume");
  expect(tabs("again")).toEqual(["coordinator", "w1"]);

  expect(mime("epic", "restart", "nope").code).toBe(1);
  expect(existsSync(join(env.HOME!, ".mime", "epics", "nope.json"))).toBe(false);
});

test("--delivery channel is passed to the sessions an epic starts", async () => {
  expect(mime("epic", "--name", "chan", "--delivery", "channel", "--detach").code).toBe(0);
  expect(await launched("chan-coordinator")).toContain("MIME_DELIVERY=channel");
  expect(state("chan").delivery).toBe("channel");
});

test("bad names and flags are refused before anything opens", () => {
  const badDelivery = mime("epic", "--name", "x1", "--delivery", "carrier-pigeon", "--detach");
  expect(badDelivery.code).toBe(1);
  expect(badDelivery.out).toContain("--delivery must be tmux or channel");

  const badName = mime("epic", "--name", "Has Space", "--detach");
  expect(badName.code).toBe(1);
  expect(badName.out).toContain("Invalid epic name");

  // A bare word is not taken as a name, so a typo never opens an epic.
  const bare = mime("epic", "x1", "--detach");
  expect(bare.code).toBe(1);
  expect(bare.out).toContain("--name x1");

  expect(tmux("list-sessions", "-F", "#{session_name}").split("\n")).not.toContain("mime-x1");
  expect(existsSync(join(env.HOME!, ".mime", "epics", "x1.json"))).toBe(false);
});

test("mime epic without --name opens an epic under a placeholder name for the coordinator to replace", async () => {
  const opened = mime("epic", "--detach");
  expect(opened.code).toBe(0);
  const name = opened.out.match(/Opened epic "(epic-[0-9a-f]{6})"/)?.[1];
  expect(name).toBeDefined();
  expect(state(name!)).toMatchObject({ epic: name, repo, named: false });
  const launch = await launched(`${name}-coordinator`);
  expect(launch).toContain("arg=/mime:epic-coordinator");
  expect(launch).toContain(`MIME_EPIC=${name}`);
});

test("mime main opens the main agent in its own session, with no first prompt, outside the epic list", async () => {
  const opened = mime("main", "--detach");
  expect(opened.code).toBe(0);
  expect(tmux("list-windows", "-t", "=mime-main", "-F", "#{window_name}")).toBe("main");
  const launch = await launched("main");
  expect(launch).toContain("MIME_ROLE=main");
  expect(launch).toContain("MIME_DELIVERY=tmux");
  expect(launch).toContain(`cwd=${repo}`);
  expect(launch).not.toContain("arg=/mime:");
  expect(mime("epic", "list").out).not.toContain("main");

  // A second run opens no second main agent, and no epic may take its name.
  expect(mime("main", "--detach").code).toBe(0);
  expect(tmux("list-windows", "-t", "=mime-main", "-F", "#{window_name}")).toBe("main");
  expect(mime("epic", "--name", "main", "--detach").code).toBe(1);
});

test("an epic the main agent started resumes with its brief, still reporting to the main agent", async () => {
  const epicsDir = join(env.HOME!, ".mime", "epics");
  writeFileSync(join(epicsDir, "lim.json"), JSON.stringify({ epic: "lim", repo, named: true, lead: "main", delivery: "tmux", createdAt: "2026-12-17T00:00:00.000Z", workers: {} }));
  writeFileSync(join(epicsDir, "lim.brief.md"), "Goal: limits\n");

  expect(mime("epic", "--name", "lim", "--detach").code).toBe(0);
  const launch = await launched("lim-coordinator");
  expect(launch).toContain(`arg=/mime:epic-coordinator ${join(epicsDir, "lim.brief.md")}`);
  expect(launch).toContain("MIME_LEAD=main");
});
