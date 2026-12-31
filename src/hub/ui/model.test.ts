import { expect, test } from "bun:test";
import type { AgentStatus } from "../../lib/hub-client";
import type { PresenceMeta } from "../../lib/presence";
import { toMembership } from "../../lib/membership";
import { LOOK_BACK } from "../../lib/needs";
import { addDismissed, groupByEpic, removeDismissed, sortNeeds, withPresence, type Need } from "./model";

const agent = (name: string, meta?: Partial<PresenceMeta>): AgentStatus => ({
  name,
  online: meta !== undefined,
  presence: meta ? { name, status: "online", meta, updatedAt: "2026-12-17T00:00:00.000Z" } : null,
  ...toMembership(meta ?? {}),
});
const offline = (agent: AgentStatus): AgentStatus => ({ ...agent, online: false, presence: null });

const names = (members: { agent: AgentStatus }[]) => members.map((member) => member.agent.name);

test("agents in an epic get its section, coordinator first, then workers", () => {
  const { epics, rest } = groupByEpic([
    agent("waf-8571", { epic: "waf", role: "worker" }),
    agent("waf-8569", { epic: "waf", role: "worker" }),
    agent("waf-coordinator", { epic: "waf", role: "coordinator" }),
  ]);

  expect(rest).toEqual([]);
  expect(epics.map((group) => group.epic)).toEqual(["waf"]);
  expect(names(epics[0]!.members)).toEqual(["waf-coordinator", "waf-8569", "waf-8571"]);
  expect(epics[0]!.members.map((member) => member.role)).toEqual(["coordinator", "worker", "worker"]);
});

test("agents outside any epic, online or not, stay in the plain list", () => {
  const { epics, rest } = groupByEpic([
    agent("solo", { harness: "Claude Code" }),
    agent("gone"),
    agent("waf-coordinator", { epic: "waf", role: "coordinator" }),
  ]);

  expect(rest.map((a) => a.name)).toEqual(["solo", "gone"]);
  expect(epics.map((group) => group.epic)).toEqual(["waf"]);
});

test("each epic gets its own section, sorted by name, and an epic with no agents has none", () => {
  const { epics } = groupByEpic([
    agent("waf-coordinator", { epic: "waf", role: "coordinator" }),
    agent("api-1", { epic: "api", role: "worker" }),
    agent("api-coordinator", { epic: "api", role: "coordinator" }),
  ]);

  expect(epics.map((group) => group.epic)).toEqual(["api", "waf"]);
  expect(names(epics[0]!.members)).toEqual(["api-coordinator", "api-1"]);
  expect(groupByEpic([]).epics).toEqual([]);
});

test("an agent with an epic but no known role is listed after the coordinator and workers, unmarked", () => {
  const { epics } = groupByEpic([
    agent("waf-old", { epic: "waf" }),
    agent("waf-x", { epic: "waf", role: "boss" as never }),
    agent("waf-1", { epic: "waf", role: "worker" }),
    agent("waf-coordinator", { epic: "waf", role: "coordinator" }),
  ]);

  expect(names(epics[0]!.members)).toEqual(["waf-coordinator", "waf-1", "waf-old", "waf-x"]);
  expect(epics[0]!.members.slice(2).map((member) => member.role)).toEqual([null, null]);
});

test("offline agents stay in their epic with their role, even when nobody in it is online", () => {
  const { epics, rest } = groupByEpic([
    offline(agent("waf-1", { epic: "waf", role: "worker" })),
    agent("waf-2", { epic: "waf", role: "worker" }),
    offline(agent("waf-coordinator", { epic: "waf", role: "coordinator" })),
    offline(agent("api-1", { epic: "api", role: "worker" })),
  ]);

  expect(rest).toEqual([]);
  expect(epics.map((group) => group.epic)).toEqual(["api", "waf"]);
  expect(epics[1]!.members.map(({ agent, role }) => [agent.name, role, agent.online])).toEqual([
    ["waf-coordinator", "coordinator", false],
    ["waf-1", "worker", false],
    ["waf-2", "worker", true],
  ]);
});

test("going offline keeps the epic; coming back takes the one the agent now publishes", () => {
  const before = agent("waf-1", { epic: "waf", role: "worker" });
  const gone = withPresence(before, { ...before.presence!, meta: {} }, false);
  expect(gone).toEqual({ name: "waf-1", online: false, presence: null, epic: "waf", role: "worker" });

  const moved = agent("waf-1", { epic: "api", role: "coordinator" });
  expect(withPresence(gone, moved.presence!, true)).toEqual(moved);
  const left = agent("waf-1", { harness: "Claude Code" });
  expect(withPresence(gone, left.presence!, true)).toEqual(left);
});

const NOW = Date.parse("2030-01-15T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const need = (id: string, hoursAgo: number, from = "atlas-tiles"): Need => ({
  kind: "question",
  message: { id, from, to: "you", thread: "direct", intent: "ask", body: id, ts: new Date(NOW - hoursAgo * HOUR).toISOString() },
});
const AGENTS = [agent("atlas-tiles")];
const sorted = (needs: Need[], more: Partial<Parameters<typeof sortNeeds>[1]> = {}) => {
  const lists = sortNeeds(needs, { agents: AGENTS, dismissed: {}, undoable: [], now: NOW, ...more });
  return Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, list.map(({ message }) => message.id)]));
};

test("a request becomes older after a day", () => {
  expect(sorted([need("new", 1), need("a-day", 24), need("old", 24.1)])).toEqual({ current: ["new", "a-day"], older: ["old"], undoable: [] });
});

test("requests from removed agents are left out, but only once the agent list has loaded", () => {
  const needs = [need("here", 1), need("gone", 1, "harbor-forms"), need("gone-old", 48, "harbor-forms")];
  expect(sorted(needs)).toEqual({ current: ["here"], older: [], undoable: [] });
  expect(sorted(needs, { agents: undefined })).toEqual({ current: ["here", "gone"], older: ["gone-old"], undoable: [] });
  expect(sorted(needs, { agents: [] })).toEqual({ current: [], older: [], undoable: [] });
});

test("a dismissed request counts nowhere, and can be undone for a moment", () => {
  const needs = [need("new", 1), need("old", 48)];
  const dismissed = addDismissed({}, needs);
  expect(sorted(needs, { dismissed })).toEqual({ current: [], older: [], undoable: [] });
  expect(sorted(needs, { dismissed, undoable: ["old"] })).toEqual({ current: [], older: [], undoable: ["old"] });
  expect(sorted(needs, { dismissed: removeDismissed(dismissed, [needs[0]!]) })).toEqual({ current: ["new"], older: [], undoable: [] });
});

test("the stored dismissals keep only the newest messages", () => {
  const many = Array.from({ length: LOOK_BACK }, (_, index) => need(`m${index}`, index + 1));
  const dismissed = addDismissed(addDismissed({}, many), [need("latest", 0)]);
  expect(Object.keys(dismissed)).toHaveLength(LOOK_BACK);
  expect("latest" in dismissed).toBe(true);
  expect(`m${LOOK_BACK - 1}` in dismissed).toBe(false);
});
