import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { closeEpic, closeTab, epicRunning, focusTab, listEpics, listTabs, openEpic, openTab, paneIsAsking, typeInto } from "./terminal";

// Runs against a real tmux server: the tabs are throwaway `cat` and `sleep` processes.
const epic = `test${process.pid}`;
const launch = (name: string, command: string[]) => ({ name, cwd: process.cwd(), command, env: { MIME_TEST: "1" } });

const capture = (pane: string) => spawnSync("tmux", ["capture-pane", "-p", "-t", pane], { encoding: "utf8" }).stdout;
const until = async (check: () => boolean, tries = 50) => {
  for (let i = 0; i < tries && !check(); i++) await Bun.sleep(50);
};

afterAll(() => {
  if (epicRunning(epic)) closeEpic(epic);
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

test("a message longer than a tmux command line is typed whole", { timeout: 15000 }, async () => {
  openTab(epic, launch("long", ["cat"]));
  const pane = listTabs(epic).find((tab) => tab.name === "long")!.pane;
  // 20 KB, past tmux's ~16 KB command limit, in short lines so the terminal's line limit is not what
  // is tested. A terminal takes a few seconds to echo that much.
  typeInto(pane, `${"x".repeat(79)}\n`.repeat(250) + "end-of-brief");
  await until(() => capture(pane).split("end-of-brief").length > 2, 200);
  expect(capture(pane).split("end-of-brief").length).toBeGreaterThan(2);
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

test("closing the epic ends every tab", () => {
  closeEpic(epic);
  expect(epicRunning(epic)).toBe(false);
  expect(listTabs(epic)).toEqual([]);
});
