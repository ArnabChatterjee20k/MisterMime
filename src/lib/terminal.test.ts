import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { closeEpic, closeTab, epicRunning, focusTab, listEpics, listTabs, openEpic, openTab, typeInto } from "./terminal";

// Runs against a real tmux server: the tabs are throwaway `cat` and `sleep` processes.
const epic = `test${process.pid}`;
const launch = (name: string, command: string[]) => ({ name, cwd: process.cwd(), command, env: { MIME_TEST: "1" } });

const capture = (pane: string) => spawnSync("tmux", ["capture-pane", "-p", "-t", pane], { encoding: "utf8" }).stdout;
const until = async (check: () => boolean) => {
  for (let i = 0; i < 50 && !check(); i++) await Bun.sleep(50);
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

test("closing the epic ends every tab", () => {
  closeEpic(epic);
  expect(epicRunning(epic)).toBe(false);
  expect(listTabs(epic)).toEqual([]);
});
