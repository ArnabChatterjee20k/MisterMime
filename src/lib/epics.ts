import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { toAgentName } from "../core/names";
import { SERVER } from "./config";
import type { Launch } from "./terminal";

// An epic is one piece of work with its own terminal (a tmux session): a coordinator tab and one tab
// per worker. Its state is a small file, so a restarted coordinator knows what it started.
// The main agent, where the human discusses and decides, has a tmux session of its own (`mime-main`)
// and hands decisions to coordinators; a coordinator it started reports back to it.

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
// Every call re-reads the whole conversation, so workers compact well before the model's own limit.
const WORKER_COMPACT_WINDOW = "150000";

export const COORDINATOR_TAB = "coordinator";
// The main agent's tmux session is `mime-main`, so no epic may be called "main".
export const MAIN = "main";

// The plugin with the epic skills, loaded into every session an epic starts with --plugin-dir.
export const PLUGIN_DIR = resolve(import.meta.dir, "../../plugin");
// Skills from --plugin-dir are named <plugin>:<skill>.
export const SKILL = { coordinator: "/mime:epic-coordinator", worker: "/mime:epic-worker" } as const;

// Claude Code's own ways to delegate. Sessions of an epic don't get them, so work only goes to workers.
const DELEGATION_TOOLS = "Agent,Task,Workflow";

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
  if (input.role === "worker") env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW || WORKER_COMPACT_WINDOW;
  return launchAs(agent, input.role, input, env);
}

// The main agent's session: no epic, no first prompt; the human starts the conversation.
export function mainLaunch(input: { agent: string; cwd: string }): Launch {
  return launchAs(input.agent, "main", { tab: MAIN, cwd: input.cwd, delivery: "tmux" }, {});
}

function launchAs(
  agent: string,
  role: Role,
  input: { tab: string; cwd: string; delivery: Delivery; prompt?: string; worktree?: string; model?: string; sessionId?: string; resume?: boolean },
  env: Record<string, string>,
): Launch {
  mkdirSync(join(home(), "logs"), { recursive: true });
  const command = ["claude", "--dangerously-load-development-channels", `server:${SERVER}`, "--plugin-dir", PLUGIN_DIR, "-n", agent];
  // One argument: the flag takes a list, and would otherwise swallow the prompt.
  command.push(`--disallowedTools=${DELEGATION_TOOLS}`);
  if (input.model) command.push("--model", input.model);
  if (input.sessionId) command.push(input.resume ? "--resume" : "--session-id", input.sessionId);
  if (input.worktree) command.push("-w", input.worktree);
  if (input.prompt) command.push(input.prompt);
  return {
    name: input.tab,
    cwd: input.cwd,
    command,
    env: { ...env, MIME_AGENT: agent, MIME_ROLE: role, MIME_DELIVERY: input.delivery, MIME_LOG_FILE: logFor(agent), MIME_BUN: process.execPath },
  };
}
