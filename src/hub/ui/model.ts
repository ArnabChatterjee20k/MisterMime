import type { AgentStatus } from "../../lib/hub-client";
import type { Envelope, Intent } from "../../lib/messages";
import { toMembership } from "../../lib/membership";
import { LOOK_BACK, waiting } from "../../lib/needs";
import type { EpicRole, PresenceEntry } from "../../lib/presence";
import type { RobotStatus } from "./components/Robot";

export { isAnswered } from "../../lib/needs";

export const YOU = "you";
export const EVERYONE = "*";

export const START_COMMAND = "claude --dangerously-load-development-channels server:mister-mime";

export const clock = (ts: string) => new Date(ts).toTimeString().slice(0, 5);

export const dayOf = (time: string | number) => new Date(time).toDateString();

// "12:00" today, "Jan 14, 12:00" on another day, with the year when that differs too.
export function when(ts: string, today: string) {
  if (dayOf(ts) === today) return clock(ts);
  const date = new Date(ts);
  const year = date.getFullYear() === new Date(today).getFullYear() ? undefined : "numeric";
  return `${date.toLocaleDateString(undefined, { month: "short", day: "numeric", year })}, ${clock(ts)}`;
}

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

// What people read for each kind of message, the same everywhere. The keys are the bus's words.
export const INTENT_STYLE: Record<Intent, { label: string; bg: string; fg: string }> = {
  ask: { label: "Question", bg: "#1b2040", fg: "#a9b4ff" },
  delegate: { label: "Task", bg: "#1c1c22", fg: "#c8c8ce" },
  report: { label: "Update", bg: "#1c1c22", fg: "#a1a1aa" },
  done: { label: "Result", bg: "#10261a", fg: "#6ee7a0" },
  needs_decision: { label: "Decision", bg: "#2a1e0b", fg: "#f5b544" },
  blocked: { label: "Blocked", bg: "#331414", fg: "#f98b8b" },
};

export type Need = { message: Envelope };

// Every request without an answer, newest first. lib/needs.ts says what counts as an answer. What the page
// lists and counts is decided by sortNeeds.
export const pendingNeeds = (messages: Envelope[]): Need[] =>
  waiting(messages)
    .map((message) => ({ message }))
    .reverse();

// Requests you dismissed in this browser: message id to the message's time.
export type Dismissed = Record<string, string>;

export type SortedNeeds = {
  // What every count and "running" epic goes by.
  current: Need[];
  // Probably settled long ago, in the agent's own terminal, which the bus never sees. Listed, never counted.
  older: Need[];
  // Dismissed a moment ago, so it can still be undone. Never counted.
  undoable: Need[];
};

// What a list of messages has to know about the requests in it.
export type Requests = {
  // Every request without an answer, the dismissed ones too.
  unanswered: Need[];
  // The ids of those that "Needs you" lists, current or older.
  listed: ReadonlySet<string>;
};

const OLD_AFTER = 24 * 60 * 60 * 1000;

export const isOld = ({ message }: Need, now: number) => now - Date.parse(message.ts) > OLD_AFTER;

type SortBy = {
  // Leave out unless the list has loaded: a request from an agent that isn't on it can't be answered.
  agents: AgentStatus[] | undefined;
  dismissed: Dismissed;
  undoable: string[];
  now: number;
};

// The one place that decides whether a request is current, older or hidden.
export function sortNeeds(needs: Need[], { agents, dismissed, undoable, now }: SortBy): SortedNeeds {
  const names = agents && new Set(agents.map((agent) => agent.name));
  const reachable = needs.filter(({ message }) => !names || names.has(message.from));
  const kept = reachable.filter(({ message }) => !(message.id in dismissed));
  return {
    current: kept.filter((need) => !isOld(need, now)),
    older: kept.filter((need) => isOld(need, now)),
    undoable: reachable.filter(({ message }) => message.id in dismissed && undoable.includes(message.id)),
  };
}

// The hub looks for requests in its newest LOOK_BACK messages only, so older dismissals can be forgotten.
export function addDismissed(dismissed: Dismissed, needs: Need[]): Dismissed {
  const all = { ...dismissed, ...Object.fromEntries(needs.map(({ message }) => [message.id, message.ts])) };
  const newestFirst = Object.entries(all).sort(([, a], [, b]) => Date.parse(b) - Date.parse(a));
  return Object.fromEntries(newestFirst.slice(0, LOOK_BACK));
}

export const removeDismissed = (dismissed: Dismissed, needs: Need[]): Dismissed =>
  Object.fromEntries(Object.entries(dismissed).filter(([id]) => !needs.some(({ message }) => message.id === id)));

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
