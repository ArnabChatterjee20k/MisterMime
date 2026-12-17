import { expect, test } from "bun:test";
import type { AgentStatus } from "../../lib/hub-client";
import type { PresenceMeta } from "../../lib/presence";
import { groupByEpic } from "./model";

const agent = (name: string, meta?: Partial<PresenceMeta>): AgentStatus => ({
  name,
  online: meta !== undefined,
  presence: meta ? { name, status: "online", meta, updatedAt: "2026-12-17T00:00:00.000Z" } : null,
});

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

test("agents outside any epic, and offline agents without presence, stay in the plain list", () => {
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
