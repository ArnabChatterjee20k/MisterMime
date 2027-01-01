import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeCode } from "../claude-code/harness";
import { tmux as provider } from "./terminal";

const { closeEpic, closeTab, epicRunning, focusTab, listEpics, listTabs, openEpic, openTab, readPane, typeInto } = provider;
const paneIsAsking = (pane: string) => claudeCode.isAsking(readPane(pane));

// Runs against a real tmux server of its own (TMUX_TMPDIR), never the user's: the tabs are throwaway
// `cat` and `sleep` processes.
process.env.TMUX_TMPDIR = mkdtempSync(join(tmpdir(), "mime-tmux-"));
delete process.env.TMUX;
const tmux = (args: string[]) => spawnSync("tmux", args, { encoding: "utf8", env: process.env });
const epic = `test${process.pid}`;
const launch = (name: string, command: string[]) => ({ name, cwd: process.cwd(), command, env: { MIME_TEST: "1" } });

const capture = (pane: string) => tmux(["capture-pane", "-p", "-t", pane]).stdout;
const until = async (check: () => boolean, tries = 50) => {
  for (let i = 0; i < tries && !check(); i++) await Bun.sleep(50);
};

afterAll(() => {
  if (epicRunning(epic)) closeEpic(epic);
  tmux(["kill-server"]);
});

test("an epic is one tmux session with a tab per session", () => {
  openEpic(epic, launch("coordinator", ["sleep", "30"]));
  openTab(epic, launch("w1", ["sleep", "30"]));

  expect(epicRunning(epic)).toBe(true);
  expect(listTabs(epic).map((tab) => tab.name)).toEqual(["coordinator", "w1"]);
  expect(listEpics().find((open) => open.epic === epic)?.tabs).toBe(2);
});

test("a second tab with the same name is refused", () => {
  expect(() => openTab(epic, launch("w1", ["sleep", "30"]))).toThrow('A tab named "w1" is already open');
  expect(listTabs(epic).filter((tab) => tab.name === "w1")).toHaveLength(1);
});

test("focus brings a tab to the front and close removes only that tab", () => {
  focusTab(epic, "w1");
  expect(listTabs(epic).find((tab) => tab.active)?.name).toBe("w1");

  closeTab(epic, "w1");
  expect(listTabs(epic).map((tab) => tab.name)).toEqual(["coordinator"]);
});

test("a tab's environment reaches its program", async () => {
  openTab(epic, launch("env", ["sh", "-c", 'echo "test=$MIME_TEST"; sleep 30']));
  const pane = listTabs(epic).find((tab) => tab.name === "env")!.pane;
  await until(() => capture(pane).includes("test=1"));
  expect(capture(pane)).toContain("test=1");
});

test("a typed message arrives whole, with its newlines and quotes, and is submitted", async () => {
  openTab(epic, launch("typed", ["cat"]));
  const pane = listTabs(epic).find((tab) => tab.name === "typed")!.pane;
  typeInto(pane, `[mime] from w2 (ask):\nit's "two" lines`);
  // cat echoes the input as typed, then prints each submitted line again.
  await until(() => capture(pane).split(`it's "two" lines`).length > 2);
  expect(capture(pane)).toContain("[mime] from w2 (ask):");
  expect(capture(pane).split(`it's "two" lines`).length).toBeGreaterThan(2);
});

test("a message longer than a tmux command line arrives whole", { timeout: 15000 }, async () => {
  // 20 KB, past tmux's ~16 KB command limit. The program records exactly what it receives, with echo
  // off so the check does not wait on the terminal drawing it.
  const received = join(process.env.TMUX_TMPDIR!, "received.txt");
  openTab(epic, launch("long", ["sh", "-c", `stty -echo; cat > ${received}`]));
  const pane = listTabs(epic).find((tab) => tab.name === "long")!.pane;
  await Bun.sleep(200);
  const message = `${"x".repeat(79)}\n`.repeat(250) + "end-of-brief";
  typeInto(pane, message);
  const read = () => (existsSync(received) ? readFileSync(received, "utf8") : "");
  await until(() => read().endsWith("end-of-brief\n"), 200);
  expect(read()).toBe(`${message}\n`);
});

test("control characters in a message never reach the pane as key presses", async () => {
  openTab(epic, launch("control", ["cat"]));
  const pane = listTabs(epic).find((tab) => tab.name === "control")!.pane;
  typeInto(pane, "before\u001b[201~after\u0003end");
  await until(() => capture(pane).includes("afterend"));
  // The terminal echoes an escape as ^[ and Ctrl-C would have killed cat.
  expect(capture(pane)).toContain("before[201~afterend");
  expect(capture(pane)).not.toContain("^[");
  expect(listTabs(epic).find((tab) => tab.name === "control")?.dead).toBe(false);
});

test("a pane showing a numbered choice counts as asking, a plain prompt does not", async () => {
  // What Claude Code shows for a permission prompt, and a past prompt that starts with a number.
  openTab(epic, launch("asking", ["sh", "-c", "printf ' Do you want to proceed?\\n ❯ 1. Yes\\n   2. No\\n esc to cancel\\n'; sleep 30"]));
  openTab(epic, launch("idle", ["sh", "-c", "printf '❯ 1. fix the login test\\n⏺ Done.\\n'; sleep 30"]));
  const pane = (name: string) => listTabs(epic).find((tab) => tab.name === name)!.pane;
  await until(() => capture(pane("asking")).includes("2. No") && capture(pane("idle")).includes("Done."));

  expect(paneIsAsking(pane("asking"))).toBe(true);
  expect(paneIsAsking(pane("idle"))).toBe(false);
});

test("tabs and permission prompts are read the same outside a UTF-8 locale", () => {
  const saved = { LC_ALL: process.env.LC_ALL, LANG: process.env.LANG };
  process.env.LC_ALL = process.env.LANG = "C";
  try {
    expect(listEpics().find((open) => open.epic === epic)?.tabs).toBeGreaterThan(0);
    const asking = listTabs(epic).find((tab) => tab.name === "asking");
    expect(asking).toBeDefined();
    // Missing this prompt would let a typed message's Enter answer it.
    expect(paneIsAsking(asking!.pane)).toBe(true);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("the tests run on their own tmux server, not the user's", () => {
  const socket = tmux(["display-message", "-p", "-t", `=mime-${epic}`, "#{socket_path}"]).stdout.trim();
  expect(socket.startsWith(realpathSync(process.env.TMUX_TMPDIR!))).toBe(true);
});

test("closing the epic ends every tab", () => {
  closeEpic(epic);
  expect(epicRunning(epic)).toBe(false);
  expect(listTabs(epic)).toEqual([]);
});
