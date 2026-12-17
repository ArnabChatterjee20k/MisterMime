import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { toAgentName } from "./agents";
import { SERVER } from "./config";
import type { Launch } from "./terminal";

// An epic is one piece of work with its own terminal (a tmux session): a coordinator tab and one tab
// per worker. Its state is a small file, so a restarted coordinator knows what it started.

export type Delivery = "channel" | "tmux";
export type Role = "coordinator" | "worker";

export type Worker = { agent: string; issue?: string; worktree?: string; startedAt: string };

export type Epic = {
  epic: string;
  repo: string;
  // False while the epic has the placeholder name it was opened with; the coordinator names it.
  named?: boolean;
  board?: string;
  delivery: Delivery;
  createdAt: string;
  workers: Record<string, Worker>;
};

export const COORDINATOR_TAB = "coordinator";

// The plugin with the epic skills, loaded into every session an epic starts with --plugin-dir.
export const PLUGIN_DIR = resolve(import.meta.dir, "../../plugin");
// Skills from --plugin-dir are named <plugin>:<skill>.
export const SKILL = { coordinator: "/mime:epic-coordinator", worker: "/mime:epic-worker" } as const;

const EPIC_NAME = /^[a-z0-9][a-z0-9-]{0,15}$/;
const TAB_NAME = /^[a-z0-9][a-z0-9-]{0,14}$/;

export function assertEpicName(name: string) {
  if (!EPIC_NAME.test(name)) throw new Error(`Invalid epic name "${name}": lowercase letters, digits or -, at most 16`);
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

// Moves an epic's saved state to a new name, marking it named.
export function renameEpicState(from: string, to: string) {
  const state = readEpic(from);
  if (!state) throw new Error(`No saved state for epic "${from}".`);
  writeEpic({ ...state, epic: to, named: true });
  rmSync(fileFor(from), { force: true });
}

// The command and environment for one session of an epic. The session joins the bus under its agent
// name, knows its epic and role, and gets the epic skills.
export function sessionLaunch(input: {
  epic: string;
  tab: string;
  role: Role;
  cwd: string;
  delivery: Delivery;
  prompt?: string;
  worktree?: string;
}): Launch {
  const agent = agentFor(input.epic, input.tab);
  mkdirSync(join(home(), "logs"), { recursive: true });
  const command = ["claude", "--dangerously-load-development-channels", `server:${SERVER}`, "--plugin-dir", PLUGIN_DIR, "-n", agent];
  if (input.worktree) command.push("-w", input.worktree);
  if (input.prompt) command.push(input.prompt);
  return {
    name: input.tab,
    cwd: input.cwd,
    command,
    env: {
      MIME_AGENT: agent,
      MIME_EPIC: input.epic,
      MIME_ROLE: input.role,
      MIME_DELIVERY: input.delivery,
      MIME_COORDINATOR: agentFor(input.epic, COORDINATOR_TAB),
      MIME_LOG_FILE: logFor(agent),
    },
  };
}
