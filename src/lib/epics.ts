import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SessionSpec } from "../core/harness";
import { toAgentName } from "../core/names";
import type { Launch } from "../core/terminal";
import { harness } from "../providers/active/machine";

// An epic is one piece of work with its own terminal (a tmux session): a coordinator tab and one tab
// per worker. Its state is a small file, so a restarted coordinator knows what it started.
// The main agent, where the human discusses and decides, has a tmux session of its own (`mime-main`)
// and hands decisions to coordinators; a coordinator it started reports back to it.

// How messages reach a session: over its MCP connection ("channel"), or typed into its terminal. The second
// is called "tmux" in saved epics and in MIME_DELIVERY, whatever the terminal is.
export type Delivery = "channel" | "tmux";
export type Role = "main" | "coordinator" | "worker";

export type Worker = { agent: string; issue?: string; worktree?: string; model?: string; sessionId?: string; startedAt: string };
export type ClosedWorker = Worker & { name: string; closedAt: string };

export type Epic = {
  epic: string;
  repo: string;
  // False while the epic has the placeholder name it was opened with; the coordinator names it.
  named?: boolean;
  board?: string;
  // The agent the coordinator reports to: the main agent that started the epic. None means the human.
  lead?: string;
  delivery: Delivery;
  createdAt: string;
  workers: Record<string, Worker>;
  // Workers whose tab is gone, kept so `mime usage` can still count them.
  closed?: ClosedWorker[];
  // One session per time the epic was opened.
  coordinatorSessions?: string[];
  // How many workers may run at once; MAX_WORKERS when not set.
  maxWorkers?: number;
};

export const MAX_WORKERS = 3;

export const COORDINATOR_TAB = "coordinator";
// The main agent's tmux session is `mime-main`, so no epic may be called "main".
export const MAIN = "main";

const EPIC_NAME = /^[a-z0-9][a-z0-9-]{0,15}$/;
const TAB_NAME = /^[a-z0-9][a-z0-9-]{0,14}$/;

export function assertEpicName(name: string) {
  if (!EPIC_NAME.test(name) || name === MAIN) {
    throw new Error(`Invalid epic name "${name}": lowercase letters, digits or -, at most 16, not "${MAIN}"`);
  }
}

export function assertTabName(name: string) {
  if (!TAB_NAME.test(name) || name === COORDINATOR_TAB) {
    throw new Error(`Invalid worker name "${name}": lowercase letters, digits or -, at most 15, not "${COORDINATOR_TAB}"`);
  }
}

// What an epic opened without --name is called until its coordinator names it.
export const placeholderName = () => `epic-${randomBytes(3).toString("hex")}`;

// Agent names are at most 32 characters; an epic name of 16 and a tab name of 15 always fit.
export const agentFor = (epic: string, tab: string) => toAgentName(`${epic}-${tab}`);

// HOME first, as Node does; Bun's homedir() ignores it.
const home = () => join(process.env.HOME || homedir(), ".mime");
const fileFor = (epic: string) => join(home(), "epics", `${epic}.json`);
export const logFor = (agent: string) => join(home(), "logs", `${agent}.log`);
// The main agent's bus name right now. It can change (set_name, mime main --name, a -2 suffix from the
// hub), so the main agent records it on every sign-in and its coordinators look it up when they need it.
const mainAgentFile = () => join(home(), "main.json");

export function writeMainAgent(name: string) {
  mkdirSync(home(), { recursive: true });
  writeFileSync(mainAgentFile(), JSON.stringify({ agent: name }) + "\n");
}

// Who a coordinator started by the main agent reports to: the main agent's current name, else the name
// it had when it started the epic.
export function leadName(startedBy: string | undefined) {
  if (!startedBy) return undefined;
  try {
    const recorded = JSON.parse(readFileSync(mainAgentFile(), "utf8")).agent;
    return typeof recorded === "string" && recorded ? recorded : startedBy;
  } catch {
    return startedBy;
  }
}

// What the main agent handed the coordinator, passed to it as a file so its size never matters.
export const briefFor = (epic: string) => join(home(), "epics", `${epic}.brief.md`);

export function writeBrief(epic: string, brief: string) {
  mkdirSync(join(home(), "epics"), { recursive: true });
  writeFileSync(briefFor(epic), brief.trim() + "\n");
  return briefFor(epic);
}

export function readEpic(epic: string): Epic | null {
  try {
    return JSON.parse(readFileSync(fileFor(epic), "utf8")) as Epic;
  } catch {
    return null;
  }
}

export function writeEpic(state: Epic) {
  mkdirSync(join(home(), "epics"), { recursive: true });
  writeFileSync(fileFor(state.epic), JSON.stringify(state, null, 2) + "\n");
}

export function updateEpic(epic: string, change: (state: Epic) => void) {
  const state = readEpic(epic);
  if (!state) throw new Error(`No saved state for epic "${epic}". Start it with: mime epic ${epic}`);
  change(state);
  writeEpic(state);
  return state;
}

// Moves a worker from the epic's current workers to its closed ones.
export function retireWorker(state: Epic, name: string) {
  const worker = state.workers[name];
  if (!worker) return;
  state.closed = [...(state.closed ?? []), { ...worker, name, closedAt: new Date().toISOString() }];
  delete state.workers[name];
}

// Moves an epic's saved state to a new name, marking it named.
export function renameEpicState(from: string, to: string) {
  const state = readEpic(from);
  if (!state) throw new Error(`No saved state for epic "${from}".`);
  writeEpic({ ...state, epic: to, named: true });
  rmSync(fileFor(from), { force: true });
  try {
    writeFileSync(briefFor(to), readFileSync(briefFor(from)));
    rmSync(briefFor(from), { force: true });
  } catch {
    // No brief: the epic was opened by hand.
  }
}

// The command and environment for one session of an epic. The session joins the bus under its agent
// name, knows its epic and role, and gets the epic skills.
export function sessionLaunch(input: {
  epic: string;
  tab: string;
  role: Exclude<Role, "main">;
  cwd: string;
  delivery: Delivery;
  prompt?: string;
  worktree?: string;
  lead?: string;
  model?: string;
  sessionId?: string;
  // Continue the conversation `sessionId` names instead of starting one under it.
  resume?: boolean;
}): Launch {
  const agent = agentFor(input.epic, input.tab);
  const env: Record<string, string> = {
    MIME_EPIC: input.epic,
    MIME_COORDINATOR: agentFor(input.epic, COORDINATOR_TAB),
  };
  if (input.lead) env.MIME_LEAD = input.lead;
  const { tab, cwd, delivery, prompt, worktree, model, sessionId, resume } = input;
  return launchAs(input.role, delivery, { tab, agent, cwd, env, prompt, worktree, model, sessionId, resume, compactEarly: input.role === "worker" });
}

// The main agent's session: no epic, no first prompt; the human starts the conversation.
export function mainLaunch({ agent, cwd }: { agent: string; cwd: string }): Launch {
  return launchAs("main", "tmux", { tab: MAIN, agent, cwd, env: {} });
}

// What every session mime starts is told about itself. mcp/edge.ts reads it.
function launchAs(role: Role, delivery: Delivery, spec: SessionSpec): Launch {
  mkdirSync(join(home(), "logs"), { recursive: true });
  const identity = { MIME_AGENT: spec.agent, MIME_ROLE: role, MIME_DELIVERY: delivery, MIME_LOG_FILE: logFor(spec.agent), MIME_BUN: process.execPath };
  return harness.launch({ ...spec, env: { ...spec.env, ...identity } });
}
