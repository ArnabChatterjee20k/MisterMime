import type { AgentStatus } from "../../lib/hub-client";
import type { Envelope } from "../../lib/messages";
import type { RobotStatus } from "./components/Robot";
import { groupByEpic, pluralize, robotStatus, type EpicMember, type Need, type SortedNeeds } from "./model";

export type Epic = {
  name: string;
  // Someone is online, or something current waits for you. Agents are never deleted by themselves, so most epics are old ones.
  running: boolean;
  coordinator: AgentStatus | undefined;
  // Everyone else, in groupByEpic's order.
  workers: EpicMember[];
  needs: SortedNeeds;
  // From or to a member, oldest first.
  messages: Envelope[];
  latest: { kind: "result" | "update"; message: Envelope } | undefined;
};

export type Team = {
  epics: Epic[];
  // Agents outside any epic.
  others: AgentStatus[];
  epicOf: (agent: string) => string | undefined;
};

// Epics as the page shows them. Who belongs to which epic comes only from groupByEpic.
export function teamOf(agents: AgentStatus[], messages: Envelope[], needs: SortedNeeds): Team {
  const { epics, rest } = groupByEpic(agents);
  const membership = new Map(epics.flatMap(({ epic, members }) => members.map(({ agent }) => [agent.name, epic] as const)));

  return {
    others: rest,
    epicOf: (agent) => membership.get(agent),
    epics: epics.map(({ epic, members }) => {
      const inEpic = (agent: string) => membership.get(agent) === epic;
      const coordinators = members.filter((member) => member.role === "coordinator");
      const lead = coordinators.find((member) => member.agent.online) ?? coordinators[0];
      const own = messages.filter((message) => inEpic(message.from) || inEpic(message.to));
      const asked = (list: Need[]) => list.filter((need) => inEpic(need.message.from));
      const waiting = { current: asked(needs.current), older: asked(needs.older), undoable: asked(needs.undoable) };
      const result = own.findLast((message) => message.intent === "done" && inEpic(message.from));
      const update = own.findLast((message) => message.intent === "report" && message.from === lead?.agent.name);
      return {
        name: epic,
        running: waiting.current.length > 0 || members.some((member) => member.agent.online),
        coordinator: lead?.agent,
        workers: members.filter((member) => member !== lead),
        needs: waiting,
        messages: own,
        latest: result ? { kind: "result", message: result } : update && { kind: "update", message: update },
      };
    }),
  };
}

const STATES: RobotStatus[] = ["working", "online", "idle", "offline"];

// How many agents are in each state, busiest first, without the empty ones.
export function stateCounts(agents: AgentStatus[]) {
  return STATES.map((state) => ({ state, count: agents.filter((agent) => robotStatus(agent) === state).length })).filter(
    ({ count }) => count > 0,
  );
}

export const busiestFirst = (agents: AgentStatus[]) =>
  [...agents].sort((a, b) => STATES.indexOf(robotStatus(a)) - STATES.indexOf(robotStatus(b)));

export const waitingText = (count: number) => pluralize(count, "thing needs you", "things need you");

// Workers are usually named after their epic: "harbor-auth" is "auth" in harbor.
export function splitName(name: string, epic: string | undefined): [prefix: string, own: string] {
  const prefix = `${epic}-`;
  return epic && name.startsWith(prefix) && name !== prefix ? [prefix, name.slice(prefix.length)] : ["", name];
}

export function ago(ts: string, now: number) {
  const minutes = Math.floor((now - Date.parse(ts)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return pluralize(Math.floor(minutes / (24 * 60)), "day ago", "days ago");
}
