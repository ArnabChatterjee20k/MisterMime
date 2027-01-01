import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// The edge runs as Claude Code would run it: a child process spoken to over MCP stdio. Everything it
// touches is a scratch copy: its own HOME, its own tmux server, a stand-in `claude` on PATH that records
// how it was launched, and an unreachable hub.
const root = mkdtempSync(join(tmpdir(), "mime-edge-"));
const bin = join(root, "bin");
const launches = join(root, "launches");
const repo = join(root, "repo");
for (const dir of [bin, launches, repo]) mkdirSync(dir, { recursive: true });
writeFileSync(
  join(bin, "claude"),
  `#!/bin/sh
{ echo "cwd=$PWD"; for arg in "$@"; do echo "arg=$arg"; done; env | grep '^MIME_' | sort; } > "${launches}/.$MIME_AGENT"
mv "${launches}/.$MIME_AGENT" "${launches}/$MIME_AGENT"
exec sleep 300
`,
);
chmodSync(join(bin, "claude"), 0o755);

// A test run inside an epic tab inherits that tab's identity; none of it may reach the edges here.
for (const key of Object.keys(process.env)) if (key.startsWith("MIME_") || key === "TMUX_PANE") delete process.env[key];
process.env.HOME = join(root, "home");
process.env.TMUX_TMPDIR = mkdtempSync(join(tmpdir(), "mime-tmux-"));
process.env.PATH = `${bin}:${process.env.PATH}`;
delete process.env.TMUX;
const { writeEpic, readEpic, writeMainAgent } = await import("../lib/epics");
const { closeEpic, closeTab, epicRunning, listEpics, listTabs, openEpic } = (await import("../providers/active/machine")).terminal;

const EDGE = resolve(import.meta.dir, "edge.ts");
const epic = "e1";
const baseEnv = () => ({ ...(process.env as Record<string, string>), MIME_HUB: "http://127.0.0.1:9", MIME_KEY: "test" });

const clients: Client[] = [];
async function edge(env: Record<string, string>) {
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [EDGE], env: { ...baseEnv(), ...env } }));
  clients.push(client);
  return client;
}
const coordinator = () => edge({ MIME_EPIC: epic, MIME_ROLE: "coordinator", MIME_AGENT: "e1-coordinator" });
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: result.content.map((part) => part.text).join("\n"), isError: result.isError === true };
};
const launched = async (agent: string) => {
  const file = join(launches, agent);
  for (let i = 0; i < 100 && !existsSync(file); i++) await Bun.sleep(50);
  return readFileSync(file, "utf8");
};

beforeAll(() => {
  writeEpic({ epic, repo, delivery: "tmux", createdAt: "2026-12-17T00:00:00.000Z", workers: {} });
  openEpic(epic, { name: "coordinator", cwd: repo, command: ["sleep", "300"], env: {} });
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

afterAll(() => {
  if (epicRunning(epic)) closeEpic(epic);
  spawnSync("tmux", ["kill-server"], { env: process.env });
});

test("the main agent and plain sessions can start epics, a coordinator gets the worker tools, a worker neither", async () => {
  const names = async (client: Client) => (await client.listTools()).tools.map((tool) => tool.name);
  const lead = await coordinator();
  const main = await edge({ MIME_ROLE: "main", MIME_AGENT: "main" });
  const worker = await edge({ MIME_EPIC: epic, MIME_ROLE: "worker", MIME_AGENT: "e1-w9" });
  const plain = await edge({});

  expect(await names(main)).toEqual(["send", "agents", "set_name", "connect", "start_epic", "epics", "spawn_worker"]);
  expect(await names(lead)).toEqual(["send", "agents", "set_name", "connect", "name_epic", "spawn_worker", "workers", "focus_worker", "close_worker"]);
  expect(await names(worker)).toEqual(["send", "agents", "set_name", "connect"]);
  expect(await names(plain)).toEqual(["send", "agents", "set_name", "connect", "start_epic", "epics", "spawn_worker"]);

  // Calling a tool it was not given changes nothing either.
  expect((await call(worker, "spawn_worker", { name: "sneaky" })).isError).toBe(true);
  expect((await call(lead, "start_epic", { brief: "sneaky" })).isError).toBe(true);
  expect((await call(main, "spawn_worker", { name: "sneaky" })).isError).toBe(true);
  expect((await call(worker, "start_epic", { brief: "sneaky" })).isError).toBe(true);
  expect(listTabs(epic).map((tab) => tab.name)).toEqual(["coordinator"]);
  expect(readEpic("sneaky")).toBeNull();
});

test("each session is told who it is and who it reports to", async () => {
  const instructions = async (env: Record<string, string>) => (await edge(env)).getInstructions() ?? "";

  expect(await instructions({ MIME_ROLE: "main", MIME_AGENT: "main" })).toContain("mime:handoff");
  expect(await instructions({ MIME_EPIC: epic, MIME_ROLE: "coordinator", MIME_AGENT: "e1-coordinator", MIME_LEAD: "main" })).toContain('report to the main agent: send to "lead"');
  expect(await instructions({ MIME_EPIC: epic, MIME_ROLE: "coordinator", MIME_AGENT: "e1-coordinator" })).toContain('report to the human ("you")');
  expect(await instructions({ MIME_EPIC: epic, MIME_ROLE: "worker", MIME_AGENT: "e1-w9", MIME_COORDINATOR: "e1-coordinator" })).toContain('for coordinator "e1-coordinator"');
});

test("spawn_worker opens a tab running claude as a worker on its issue, in its own worktree", async () => {
  const lead = await coordinator();
  const result = await call(lead, "spawn_worker", { name: "w1", issue: "https://github.com/acme/api/issues/1" });
  expect(result.isError).toBe(false);

  expect(listTabs(epic).map((tab) => tab.name)).toEqual(["coordinator", "w1"]);
  const launch = await launched("e1-w1");
  expect(launch).toContain(`cwd=${repo}`);
  expect(launch).toContain("arg=--dangerously-load-development-channels\narg=server:mister-mime");
  expect(launch).toContain("arg=-w\narg=e1-w1");
  expect(launch).toContain("arg=/mime:epic-worker https://github.com/acme/api/issues/1");
  expect(launch).toContain("MIME_ROLE=worker");
  expect(launch).toContain("MIME_EPIC=e1");
  expect(launch).toContain("MIME_COORDINATOR=e1-coordinator");
  expect(launch).toContain("MIME_DELIVERY=tmux");
  expect(readEpic(epic)?.workers.w1).toMatchObject({ agent: "e1-w1", issue: "https://github.com/acme/api/issues/1", worktree: "e1-w1" });
});

test("a worker name already in use, or an invalid one, is refused without opening a tab", async () => {
  const lead = await coordinator();
  expect((await call(lead, "spawn_worker", { name: "w1" })).isError).toBe(true);
  expect((await call(lead, "spawn_worker", { name: "Bad Name" })).isError).toBe(true);
  expect((await call(lead, "spawn_worker", { name: "coordinator" })).isError).toBe(true);
  expect(listTabs(epic).map((tab) => tab.name)).toEqual(["coordinator", "w1"]);
});

test("spawn_worker without a worktree or issue starts in the given folder with the given prompt", async () => {
  const lead = await coordinator();
  const other = mkdtempSync(join(root, "other-"));
  await call(lead, "spawn_worker", { name: "w2", worktree: false, cwd: other, prompt: "say hi" });

  const launch = await launched("e1-w2");
  expect(launch).toContain(`cwd=${other}`);
  expect(launch).not.toContain("arg=-w");
  expect(launch).toContain("arg=/mime:epic-worker say hi");
  expect(readEpic(epic)?.workers.w2?.worktree).toBeUndefined();
});

test("workers, focus_worker and close_worker act on the epic's tabs", async () => {
  const lead = await coordinator();
  const listed = (await call(lead, "workers")).text;
  expect(listed).toContain("coordinator (front): e1-coordinator, running");
  expect(listed).toContain("w1: e1-w1, running, https://github.com/acme/api/issues/1");

  await call(lead, "focus_worker", { name: "w1" });
  expect(listTabs(epic).find((tab) => tab.active)?.name).toBe("w1");

  expect((await call(lead, "close_worker", { name: "w2" })).isError).toBe(false);
  expect(listTabs(epic).map((tab) => tab.name)).toEqual(["coordinator", "w1"]);
  expect(readEpic(epic)?.workers.w2).toBeUndefined();

  // The coordinator's own tab stays.
  expect((await call(lead, "close_worker", { name: "coordinator" })).isError).toBe(true);
  expect(listTabs(epic).some((tab) => tab.name === "coordinator")).toBe(true);
});

test("workers reports a worker whose tab was closed outside mime", async () => {
  closeTab(epic, "w1");
  const lead = await coordinator();
  expect((await call(lead, "workers")).text).toContain("w1: tab closed outside mime");
});

test("a worker given both an issue and a prompt gets both, under the epic-worker skill, on the model asked for", async () => {
  const lead = await coordinator();
  await call(lead, "spawn_worker", { name: "w3", issue: "https://github.com/acme/api/issues/3", prompt: "Only the login route", model: "sonnet" });

  const launch = await launched("e1-w3");
  expect(launch).toContain("arg=/mime:epic-worker https://github.com/acme/api/issues/3\n\nOnly the login route\n");
  expect(launch).toContain("arg=--model\narg=sonnet");
  const { sessionId, model } = readEpic(epic)!.workers.w3!;
  expect(model).toBe("sonnet");
  expect(launch).toContain(`arg=--session-id\narg=${sessionId}`);

  // A closed worker leaves the current ones but stays on record, so its usage can still be read.
  await call(lead, "close_worker", { name: "w3" });
  expect(readEpic(epic)?.workers.w3).toBeUndefined();
  expect(readEpic(epic)?.closed?.find((worker) => worker.name === "w3")).toMatchObject({ agent: "e1-w3", sessionId });

  expect((await call(lead, "spawn_worker", { name: "w4", prompt: "x", model: "--resume" })).isError).toBe(true);
  expect(listTabs(epic).some((tab) => tab.name === "w4")).toBe(false);
});

test("spawn_worker refuses past the epic's limit, and closing a worker frees a place", async () => {
  writeEpic({ epic: "cap", repo, delivery: "tmux", createdAt: "2026-12-17T00:00:00.000Z", workers: {} });
  openEpic("cap", { name: "coordinator", cwd: repo, command: ["sleep", "300"], env: {} });
  const lead = await edge({ MIME_EPIC: "cap", MIME_ROLE: "coordinator", MIME_AGENT: "cap-coordinator" });
  const spawn = (name: string) => call(lead, "spawn_worker", { name, worktree: false, prompt: "x" });
  try {
    for (const name of ["a", "b", "c"]) expect((await spawn(name)).isError).toBe(false);
    const refused = await spawn("d");
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("its limit is 3: a, b, c");
    expect(listTabs("cap").length).toBe(4);

    await call(lead, "close_worker", { name: "a" });
    expect((await spawn("d")).isError).toBe(false);

    writeEpic({ ...readEpic("cap")!, maxWorkers: 4 });
    expect((await spawn("e")).isError).toBe(false);
  } finally {
    closeEpic("cap");
  }
});

test("a session outside an epic adds a worker to an open one, which reports to that epic's coordinator", async () => {
  const main = await edge({ MIME_ROLE: "main", MIME_AGENT: "main" });
  writeEpic({ epic: "join", repo, delivery: "tmux", createdAt: "2026-12-17T00:00:00.000Z", workers: {} });
  openEpic("join", { name: "coordinator", cwd: repo, command: ["sleep", "300"], env: {} });
  try {
    const unsaid = await call(main, "spawn_worker", { name: "j1", prompt: "x" });
    expect(unsaid.isError).toBe(true);
    expect(unsaid.text).toContain("Say which epic");
    expect((await call(main, "spawn_worker", { epic: "closed", name: "j1", prompt: "x" })).isError).toBe(true);

    const added = await call(main, "spawn_worker", { epic: "join", name: "j1", worktree: false, prompt: "x" });
    expect(added.text).toContain('reports to "join-coordinator"');
    expect(await launched("join-j1")).toContain("MIME_COORDINATOR=join-coordinator");
    expect(readEpic("join")?.workers.j1?.agent).toBe("join-j1");
  } finally {
    closeEpic("join");
  }
});

test("a session that lost its role in an epic's terminal adds workers to that epic and cannot start another", async () => {
  writeEpic({ epic: "lost", repo, delivery: "tmux", createdAt: "2026-12-17T00:00:00.000Z", workers: {} });
  openEpic("lost", { name: "coordinator", cwd: repo, command: ["sleep", "300"], env: {} });
  try {
    // What `claude --resume` typed by hand gives the edge: the pane, but no MIME_ROLE or MIME_EPIC.
    const resumed = await edge({ TMUX_PANE: listTabs("lost")[0]!.pane });
    expect(resumed.getInstructions()).toContain("mime epic restart lost");

    const second = await call(resumed, "start_epic", { brief: "x", name: "second" });
    expect(second.isError).toBe(true);
    expect(second.text).toContain('belongs to epic "lost"');
    expect(epicRunning("second")).toBe(false);

    expect((await call(resumed, "spawn_worker", { name: "l1", worktree: false, prompt: "x" })).isError).toBe(false);
    expect(listTabs("lost").map((tab) => tab.name)).toEqual(["coordinator", "l1"]);
  } finally {
    closeEpic("lost");
  }
});

test("agents answers from the hub at once, even while this session's own sign-in hangs", async () => {
  const hub = Bun.serve({
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === "/api/agents" ? Response.json([{ name: "e1-w1", online: true, presence: null }]) : new Promise<Response>(() => {}),
  });
  try {
    const waiting = await edge({ MIME_HUB: `http://127.0.0.1:${hub.port}`, MIME_DELIVERY: "tmux", TMUX_PANE: "%999", MIME_AGENT: "e1-slow" });
    const listed = await Promise.race([call(waiting, "agents"), Bun.sleep(3000).then(() => null)]);
    expect(listed?.text).toBe("e1-w1: online");
  } finally {
    hub.stop(true);
  }
});

// Starts the edge under a parent shell whose arguments do or do not carry -p, as `claude -p` would,
// with the tmux delivery settings a nested run inherits from its tab. Returns the edge's log.
async function nestedRun(printMode: boolean) {
  const log = join(root, `nested-${printMode}.log`);
  const child = Bun.spawn(["sh", "-c", '"$0" "$1"; true', process.execPath, EDGE, ...(printMode ? ["-p"] : [])], {
    env: { ...baseEnv(), MIME_DELIVERY: "tmux", TMUX_PANE: "%999", MIME_AGENT: "e1-nested", MIME_LOG_FILE: log },
    stdin: "pipe",
    stdout: "ignore",
    stderr: "ignore",
  });
  for (let i = 0; i < 100 && !(existsSync(log) && readFileSync(log, "utf8").length); i++) await Bun.sleep(50);
  child.stdin.end();
  child.kill();
  return existsSync(log) ? readFileSync(log, "utf8") : "";
}

test("a claude -p run inside an epic tab stays off the bus, while an interactive one tries to join", async () => {
  expect(await nestedRun(true)).toContain("stays off the bus");
  expect(await nestedRun(false)).toContain("could not join the bus yet");
});

test("a claude -p session cannot start epics, though an interactive one can", async () => {
  const tools = async (printMode: boolean) => {
    const client = new Client({ name: "test", version: "0" });
    const args = ["-c", '"$0" "$1"; true', process.execPath, EDGE, ...(printMode ? ["-p"] : [])];
    await client.connect(new StdioClientTransport({ command: "sh", args, env: baseEnv() }));
    clients.push(client);
    return (await client.listTools()).tools.map((tool) => tool.name);
  };
  expect(await tools(true)).not.toContain("start_epic");
  expect(await tools(false)).toContain("start_epic");
});

test("name_epic renames a placeholder epic's terminal and state before any worker starts", async () => {
  writeEpic({ epic: "epic-abc123", repo, named: false, delivery: "tmux", createdAt: "2026-12-17T00:00:00.000Z", workers: {} });
  openEpic("epic-abc123", { name: "coordinator", cwd: repo, command: ["sleep", "300"], env: {} });
  const lead = await edge({ MIME_EPIC: "epic-abc123", MIME_ROLE: "coordinator", MIME_AGENT: "epic-abc123-coordinator" });

  const renamed = await call(lead, "name_epic", { name: "sidebar" });
  expect(renamed.text).toContain('The epic is now "sidebar"');
  expect(epicRunning("epic-abc123")).toBe(false);
  expect(listTabs("sidebar").map((tab) => tab.name)).toEqual(["coordinator"]);
  expect(readEpic("epic-abc123")).toBeNull();
  expect(readEpic("sidebar")).toMatchObject({ epic: "sidebar", named: true });

  // The coordinator now acts on the renamed epic.
  await call(lead, "spawn_worker", { name: "s1", worktree: false, prompt: "hi" });
  expect(listTabs("sidebar").map((tab) => tab.name)).toEqual(["coordinator", "s1"]);
  expect(await launched("sidebar-s1")).toContain("MIME_EPIC=sidebar");

  // Workers carry the name, so it is fixed from here on.
  const late = await call(lead, "name_epic", { name: "other" });
  expect(late.isError).toBe(true);
  expect(listTabs("sidebar").length).toBe(2);
  closeEpic("sidebar");
});

test("name_epic refuses a name another epic already has", async () => {
  writeEpic({ epic: "epic-def456", repo, named: false, delivery: "tmux", createdAt: "2026-12-17T00:00:00.000Z", workers: {} });
  openEpic("epic-def456", { name: "coordinator", cwd: repo, command: ["sleep", "300"], env: {} });
  const lead = await edge({ MIME_EPIC: "epic-def456", MIME_ROLE: "coordinator", MIME_AGENT: "epic-def456-coordinator" });

  // "e1" is the epic the other tests use: saved and open.
  const taken = await call(lead, "name_epic", { name: epic });
  expect(taken.isError).toBe(true);
  expect(epicRunning("epic-def456")).toBe(true);
  expect(readEpic(epic)?.epic).toBe(epic);
  closeEpic("epic-def456");
});

test("start_epic opens an epic whose coordinator gets the brief and reports to the main agent", async () => {
  const main = await edge({ MIME_ROLE: "main", MIME_AGENT: "main" });
  const brief = "Goal: rate-limit the login route.\nDone when: 429 after 10 tries a minute.";
  const started = await call(main, "start_epic", { brief, name: "limits", board: "https://github.com/orgs/acme/projects/8", cwd: repo });
  expect(started.isError).toBe(false);
  expect(started.text).toContain('"limits-coordinator" reports to you');

  expect(listTabs("limits").map((tab) => tab.name)).toEqual(["coordinator"]);
  const launch = await launched("limits-coordinator");
  const file = join(process.env.HOME!, ".mime", "epics", "limits.brief.md");
  expect(launch).toContain(`arg=/mime:epic-coordinator ${file}`);
  expect(launch).toContain("MIME_ROLE=coordinator");
  expect(launch).toContain("MIME_LEAD=main");
  expect(launch).toContain(`cwd=${repo}`);
  expect(readFileSync(file, "utf8")).toBe(`${brief}\n\nBoard: https://github.com/orgs/acme/projects/8\n`);
  expect(readEpic("limits")).toMatchObject({ epic: "limits", repo, named: true, lead: "main", board: "https://github.com/orgs/acme/projects/8" });

  expect((await call(main, "epics")).text).toContain('limits: coordinator "limits-coordinator", reports to "main"');
  closeEpic("limits");
});

test("start_epic without a name opens a placeholder epic; without a brief, or on a taken name, it opens nothing", async () => {
  const main = await edge({ MIME_ROLE: "main", MIME_AGENT: "main" });
  const started = await call(main, "start_epic", { brief: "Tidy the README", cwd: repo });
  const placeholder = started.text.match(/epic "(epic-[0-9a-f]{6})"/)?.[1];
  expect(placeholder).toBeDefined();
  expect(readEpic(placeholder!)).toMatchObject({ named: false, lead: "main" });
  closeEpic(placeholder!);

  const before = listEpics().length;
  expect((await call(main, "start_epic", { name: "nobrief" })).isError).toBe(true);
  const taken = await call(main, "start_epic", { brief: "again", name: epic });
  expect(taken.isError).toBe(true);
  expect(taken.text).toContain('send your brief to its coordinator "e1-coordinator"');
  expect((await call(main, "start_epic", { brief: "x", name: "main" })).isError).toBe(true);
  expect(listEpics().length).toBe(before);
});

test("an epic started from a plain session reports to the human, not to the session", async () => {
  const plain = await edge({});
  const started = await call(plain, "start_epic", { brief: "Move the rate limiter to the gateway", name: "handed", cwd: repo });
  expect(started.text).toContain("reports to the human");

  const launch = await launched("handed-coordinator");
  expect(launch).toContain("MIME_ROLE=coordinator");
  expect(launch).not.toContain("MIME_LEAD=");
  expect(readEpic("handed")?.lead).toBeUndefined();
  closeEpic("handed");
});

test("when the main agent's name changes, its epics report to the new name", async () => {
  const main = await edge({ MIME_ROLE: "main", MIME_AGENT: "main" });
  await call(main, "start_epic", { brief: "Goal: x", name: "renamed", cwd: repo });
  expect((await call(main, "epics")).text).toContain('renamed: coordinator "renamed-coordinator", reports to "main"');

  // What the main agent records each time it signs in, here under a new name.
  writeMainAgent("boss");
  try {
    expect((await call(main, "epics")).text).toContain('reports to "boss"');
  } finally {
    rmSync(join(process.env.HOME!, ".mime", "main.json"), { force: true });
    closeEpic("renamed");
  }
});

test("signing in tells the hub the session's epic and role, or that it has none", async () => {
  const seen = new Map<string, unknown>();
  const hub = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const { name, pid: _pid, ...rest } = (await request.json()) as { name: string; pid: number };
      seen.set(name, rest);
      return Response.json({ error: "not now" }, { status: 500 });
    },
  });
  try {
    const joining = { MIME_HUB: `http://127.0.0.1:${hub.port}`, MIME_DELIVERY: "tmux", TMUX_PANE: "%999" };
    await call(await edge({ ...joining, MIME_AGENT: "e1-w5", MIME_EPIC: epic, MIME_ROLE: "worker" }), "connect");
    await call(await edge({ ...joining, MIME_AGENT: "main", MIME_ROLE: "main" }), "connect");
    expect(Object.fromEntries(seen)).toEqual({ "e1-w5": { epic, role: "worker" }, main: { epic: null, role: null } });
  } finally {
    hub.stop(true);
  }
});
