import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// State goes under $HOME/.mime, so point HOME at a scratch folder before loading the module.
process.env.HOME = mkdtempSync(join(tmpdir(), "mime-home-"));
const { agentFor, assertEpicName, assertTabName, leadName, mainLaunch, readEpic, sessionLaunch, updateEpic, writeEpic, writeMainAgent } = await import("./epics");

test("epic and worker names always make a valid agent name", () => {
  const epic = "a".repeat(16);
  const tab = "b".repeat(15);
  assertEpicName(epic);
  assertTabName(tab);
  expect(agentFor(epic, tab)).toBe(`${epic}-${tab}`);
  expect(() => assertEpicName("a".repeat(17))).toThrow();
  expect(() => assertTabName("coordinator")).toThrow();
  expect(() => assertTabName("Has Space")).toThrow();
});

test("a worker is launched on the bus with its epic, role, coordinator and worktree", () => {
  const launch = sessionLaunch({ epic: "waf", tab: "8569", role: "worker", cwd: "/repo", delivery: "tmux", prompt: "/mime:epic-worker https://x/1", worktree: "waf-8569" });

  expect(launch.name).toBe("8569");
  expect(launch.cwd).toBe("/repo");
  expect(launch.command.slice(0, 3)).toEqual(["claude", "--dangerously-load-development-channels", "server:mister-mime"]);
  expect(launch.command).toContain("--plugin-dir");
  expect(launch.command.slice(-3)).toEqual(["-w", "waf-8569", "/mime:epic-worker https://x/1"]);
  expect(launch.env).toMatchObject({
    MIME_AGENT: "waf-8569",
    MIME_EPIC: "waf",
    MIME_ROLE: "worker",
    MIME_DELIVERY: "tmux",
    MIME_COORDINATOR: "waf-coordinator",
    MIME_BUN: process.execPath,
  });
});

test("no session mime starts gets Claude Code's own delegation tools, and the prompt stays the last argument", () => {
  for (const role of ["worker", "coordinator"] as const) {
    const { command } = sessionLaunch({ epic: "waf", tab: "t", role, cwd: "/repo", delivery: "tmux", prompt: "do it" });
    expect(command).toContain("--disallowedTools=Agent,Task,Workflow");
    expect(command.at(-1)).toBe("do it");
  }
  expect(mainLaunch({ agent: "main", cwd: "/repo" }).command).toContain("--disallowedTools=Agent,Task,Workflow");
});

test("workers compact early unless the human set a window; coordinators keep Claude Code's default", () => {
  const launch = (role: "worker" | "coordinator") => sessionLaunch({ epic: "waf", tab: "t", role, cwd: "/repo", delivery: "tmux" }).env;
  const before = process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
  try {
    delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
    expect(launch("worker").CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe("150000");
    expect(launch("coordinator").CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBeUndefined();
    process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = "300000";
    expect(launch("worker").CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe("300000");
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
    else process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = before;
  }
});

test("epic state survives a restart and records workers", () => {
  writeEpic({ epic: "waf", repo: "/repo", delivery: "tmux", createdAt: "2026-12-17T00:00:00.000Z", workers: {} });
  updateEpic("waf", (state) => {
    state.workers["8569"] = { agent: "waf-8569", issue: "https://x/1", worktree: "waf-8569", startedAt: "2026-12-17T00:00:01.000Z" };
  });

  expect(readEpic("waf")?.workers["8569"]?.agent).toBe("waf-8569");
  expect(readEpic("nope")).toBeNull();
  expect(() => updateEpic("nope", () => {})).toThrow('No saved state for epic "nope"');
});

test("a coordinator's lead is the main agent's latest recorded name, else the name it started with", () => {
  expect(leadName(undefined)).toBeUndefined();
  expect(leadName("main")).toBe("main");
  writeMainAgent("main-2");
  expect(leadName("main")).toBe("main-2");
  // An epic opened by hand has no lead, whatever the main agent is called.
  expect(leadName(undefined)).toBeUndefined();
  rmSync(join(process.env.HOME!, ".mime", "main.json"), { force: true });
});
