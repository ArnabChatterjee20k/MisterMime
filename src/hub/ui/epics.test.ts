import { expect, test } from "bun:test";
import type { AgentStatus } from "../../lib/hub-client";
import type { Envelope } from "../../lib/messages";
import { ago, busiestFirst, splitName, stateCounts, teamOf } from "./epics";
import { pendingNeeds, sortNeeds } from "./model";

const agent = (name: string, status: "online" | "idle" | "working" = "working", epic?: string, role?: "coordinator" | "worker") =>
  ({ name, online: true, epic: epic ?? null, role: role ?? null, presence: { status, meta: { epic, role } } }) as unknown as AgentStatus;

let count = 0;
const message = (from: string, to: string, intent: Envelope["intent"], body = "text") =>
  ({ id: `m${++count}`, from, to, intent, body, thread: `t${count}`, ts: new Date(count * 1000).toISOString() }) as Envelope;

const AGENTS = [
  agent("atlas-lead", "idle", "atlas", "coordinator"),
  agent("atlas-tiles", "working", "atlas", "worker"),
  agent("harbor-lead", "working", "harbor", "coordinator"),
  agent("notes"),
];
const NOW = 60 * 1000;
const sorted = (messages: Envelope[], agents: AgentStatus[], now = NOW) =>
  sortNeeds(pendingNeeds(messages), { agents, dismissed: {}, undoable: [], now });
const team = (messages: Envelope[]) => teamOf(AGENTS, messages, sorted(messages, AGENTS));

test("puts an epic's coordinator, workers, needs and messages together", () => {
  const inside = message("atlas-tiles", "atlas-lead", "report");
  const need = message("atlas-tiles", "you", "blocked");
  const elsewhere = message("harbor-lead", "you", "ask");
  const { epics, others, epicOf } = team([inside, need, elsewhere]);
  const [atlas, harbor] = epics;
  expect(atlas?.coordinator?.name).toBe("atlas-lead");
  expect(atlas?.workers.map((member) => member.agent.name)).toEqual(["atlas-tiles"]);
  expect(atlas?.messages).toEqual([inside, need]);
  expect(atlas?.needs.current.map((item) => item.message)).toEqual([need]);
  expect(harbor?.workers).toEqual([]);
  expect(others.map((other) => other.name)).toEqual(["notes"]);
  expect(epicOf("atlas-tiles")).toBe("atlas");
  expect(epicOf("notes")).toBeUndefined();
});

test("the latest result wins over a newer update from the coordinator", () => {
  const done = message("atlas-tiles", "atlas-lead", "done");
  const report = message("atlas-lead", "you", "report");
  expect(team([done, report]).epics[0]?.latest).toEqual({ kind: "result", message: done });
  expect(team([report]).epics[0]?.latest).toEqual({ kind: "update", message: report });
  expect(team([]).epics[0]?.latest).toBeUndefined();
});

test("an epic runs while someone is online or something waits for you", () => {
  const off = AGENTS.map((one) => ({ ...one, online: false }));
  expect(team([]).epics.map((epic) => epic.running)).toEqual([true, true]);
  expect(teamOf(off, [], sorted([], off)).epics.map((epic) => epic.running)).toEqual([false, false]);
  const ask = [message("atlas-tiles", "you", "ask")];
  expect(teamOf(off, ask, sorted(ask, off)).epics.map((epic) => epic.running)).toEqual([true, false]);
});

test("counts and sorts agents by state", () => {
  const list = [agent("a", "idle"), agent("b", "working"), agent("c", "idle")];
  expect(stateCounts(list)).toEqual([{ state: "working", count: 1 }, { state: "idle", count: 2 }]);
  expect(busiestFirst(list).map((one) => one.name)).toEqual(["b", "a", "c"]);
});

test("splits the epic off a name only when it is there", () => {
  expect(splitName("harbor-auth", "harbor")).toEqual(["harbor-", "auth"]);
  expect(splitName("harbormaster", "harbor")).toEqual(["", "harbormaster"]);
  expect(splitName("harbor-", "harbor")).toEqual(["", "harbor-"]);
  expect(splitName("notes", undefined)).toEqual(["", "notes"]);
});

test("tells ages in plain words", () => {
  const now = Date.parse("2030-01-15T12:00:00Z");
  const at = (minutes: number) => ago(new Date(now - minutes * 60_000).toISOString(), now);
  expect([at(0), at(5), at(125), at(1500), at(4000)]).toEqual(["just now", "5 min ago", "2 h ago", "1 day ago", "2 days ago"]);
});

test("an old request is kept with its epic, but doesn't make it running", () => {
  const offline = AGENTS.map((one) => ({ ...one, online: false, presence: null }));
  const messages = [message("atlas-tiles", "you", "ask")];
  const at = (now: number) => teamOf(offline, messages, sorted(messages, offline, now)).epics.find((epic) => epic.name === "atlas");
  expect(at(NOW)?.running).toBe(true);
  expect(at(NOW + 25 * 60 * 60 * 1000)?.running).toBe(false);
  expect(at(NOW + 25 * 60 * 60 * 1000)?.needs.older).toHaveLength(1);
});
