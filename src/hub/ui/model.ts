import type { AgentStatus } from "../../lib/hub-client";
import type { Envelope, Intent } from "../../lib/messages";
import { toMembership } from "../../lib/membership";
import { waiting } from "../../lib/needs";
import type { EpicRole, PresenceEntry } from "../../lib/presence";
import type { RobotStatus } from "./components/Robot";

export { isAnswered } from "../../lib/needs";

export const YOU = "you";
export const EVERYONE = "*";

export const START_COMMAND = "claude --dangerously-load-development-channels server:mister-mime";

export const clock = (ts: string) => new Date(ts).toTimeString().slice(0, 5);

export function robotStatus(agent: AgentStatus | undefined): RobotStatus {
  if (!agent?.online) return "offline";
  const status = agent.presence?.status;
  return status === "idle" || status === "working" ? status : "online";
}

export function statusText(agent: AgentStatus) {
  if (!agent.online) return "offline";
  return agent.presence?.status ?? "online";
}

export const STATUS_COLOR: Record<RobotStatus, string> = {
  online: "#4ade80",
  working: "#4ade80",
  idle: "#f5b544",
  offline: "#63636b",
};

export const INTENT_STYLE: Record<Intent, { label: string; bg: string; fg: string }> = {
  ask: { label: "ask", bg: "#1c1c22", fg: "#c8c8ce" },
  delegate: { label: "delegate", bg: "#1b2040", fg: "#a9b4ff" },
  report: { label: "report", bg: "#1c1c22", fg: "#c8c8ce" },
  done: { label: "done", bg: "#10261a", fg: "#6ee7a0" },
  needs_decision: { label: "needs decision", bg: "#2a1e0b", fg: "#f5b544" },
  blocked: { label: "blocked", bg: "#2a1111", fg: "#f87171" },
};

export type Need = { message: Envelope; kind: "decision" | "question" };

// What waits for you, newest first. lib/needs.ts says what counts as an answer.
export const pendingNeeds = (messages: Envelope[]): Need[] =>
  waiting(messages)
    .map((message): Need => ({ message, kind: message.intent === "ask" ? "question" : "decision" }))
    .reverse();

export const conversationWith = (messages: Envelope[], name: string) =>
  messages.filter((m) => m.from === name || m.to === name);

export const broadcasts = (messages: Envelope[]) => messages.filter((m) => m.to === EVERYONE);

export function unreadFrom(messages: Envelope[], name: string, readAt: number) {
  return messages.filter((m) => m.from === name && (m.to === YOU || m.to === EVERYONE) && Date.parse(m.ts) > readAt).length;
}

export function pluralize(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

// An agent after a live presence event. Going offline takes its presence, not its epic and role.
export const withPresence = (agent: AgentStatus, entry: PresenceEntry, online: boolean): AgentStatus =>
  online ? { ...agent, online, presence: entry, ...toMembership(entry.meta) } : { ...agent, online, presence: null };

export type EpicMember = { agent: AgentStatus; role: EpicRole | null };
export type EpicGroup = { epic: string; members: EpicMember[] };

const ROLE_ORDER = (role: EpicRole | null) => (role === "coordinator" ? 0 : role === "worker" ? 1 : 2);

// An epic's agents go into its section, online or not: its coordinator first, then its workers. Everyone
// else stays in the plain list. Only agents passed in are placed, so an epic whose agents were all
// removed has no section.
export function groupByEpic(agents: AgentStatus[]): { epics: EpicGroup[]; rest: AgentStatus[] } {
  const epics = new Map<string, EpicMember[]>();
  const rest: AgentStatus[] = [];
  for (const agent of agents) {
    if (!agent.epic) rest.push(agent);
    else epics.set(agent.epic, [...(epics.get(agent.epic) ?? []), { agent, role: agent.role }]);
  }
  const groups = [...epics].map(([epic, members]) => ({
    epic,
    members: members.sort((a, b) => ROLE_ORDER(a.role) - ROLE_ORDER(b.role) || a.agent.name.localeCompare(b.agent.name)),
  }));
  return { epics: groups.sort((a, b) => a.epic.localeCompare(b.epic)), rest };
}
