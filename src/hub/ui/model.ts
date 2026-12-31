import type { AgentStatus } from "../../lib/hub-client";
import type { Envelope, Intent } from "../../lib/messages";
import type { EpicRole } from "../../lib/presence";
import type { RobotStatus } from "./components/Robot";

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

// An agent's question or decision request to you is waiting until you reply to that agent on the
// same thread. Newest first.
export function pendingNeeds(messages: Envelope[]): Need[] {
  const needs: Need[] = [];
  messages.forEach((message, index) => {
    if (message.to !== YOU || message.from === YOU) return;
    if (message.intent !== "ask" && message.intent !== "needs_decision" && message.intent !== "blocked") return;
    const answered = messages
      .slice(index + 1)
      .some((later) => later.from === YOU && later.to === message.from && later.thread === message.thread);
    if (!answered) needs.push({ message, kind: message.intent === "ask" ? "question" : "decision" });
  });
  return needs.reverse();
}

export function isAnswered(messages: Envelope[], message: Envelope) {
  const index = messages.indexOf(message);
  return messages
    .slice(index + 1)
    .some((later) => later.from === YOU && later.to === message.from && later.thread === message.thread);
}

export const conversationWith = (messages: Envelope[], name: string) =>
  messages.filter((m) => m.from === name || m.to === name);

export const broadcasts = (messages: Envelope[]) => messages.filter((m) => m.to === EVERYONE);

export function unreadFrom(messages: Envelope[], name: string, readAt: number) {
  return messages.filter((m) => m.from === name && (m.to === YOU || m.to === EVERYONE) && Date.parse(m.ts) > readAt).length;
}

export function pluralize(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

export type EpicMember = { agent: AgentStatus; role: EpicRole | null };
export type EpicGroup = { epic: string; members: EpicMember[] };

const ROLE_ORDER = (role: EpicRole | null) => (role === "coordinator" ? 0 : role === "worker" ? 1 : 2);

// Agents that publish an epic in their presence go into that epic's section, its coordinator first,
// then its workers; everyone else stays in the plain list. Only agents passed in are placed, so an
// epic whose agents are all gone has no section.
export function groupByEpic(agents: AgentStatus[]): { epics: EpicGroup[]; rest: AgentStatus[] } {
  const epics = new Map<string, EpicMember[]>();
  const rest: AgentStatus[] = [];
  for (const agent of agents) {
    const meta = agent.presence?.meta;
    const epic = typeof meta?.epic === "string" && meta.epic ? meta.epic : undefined;
    if (!epic) {
      rest.push(agent);
      continue;
    }
    const role = meta?.role === "coordinator" || meta?.role === "worker" ? meta.role : null;
    epics.set(epic, [...(epics.get(epic) ?? []), { agent, role }]);
  }
  const groups = [...epics].map(([epic, members]) => ({
    epic,
    members: members.sort((a, b) => ROLE_ORDER(a.role) - ROLE_ORDER(b.role) || a.agent.name.localeCompare(b.agent.name)),
  }));
  return { epics: groups.sort((a, b) => a.epic.localeCompare(b.epic)), rest };
}
