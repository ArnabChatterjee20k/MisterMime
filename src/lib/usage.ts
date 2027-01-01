import type { Usage } from "../core/harness";
import { harness } from "../providers/active/machine";
import { agentFor, COORDINATOR_TAB, type Epic } from "./epics";

// What an epic's sessions used, as far as the harness can tell on this machine.

export type AgentUsage = Usage & { agent: string; found: boolean };

const nothing = (): Usage => ({ calls: 0, contextTokens: 0, longCalls: 0, reloads: 0, cost: 0, unpriced: new Set(), prs: new Set() });

function agentUsage(agent: string, sessionIds: string[]): AgentUsage {
  const usage = harness.usage(sessionIds);
  return { agent, found: usage !== null, ...(usage ?? nothing()) };
}

export function epicUsage(state: Epic) {
  const workers = [...(state.closed ?? []), ...Object.values(state.workers)];
  return {
    coordinator: agentUsage(agentFor(state.epic, COORDINATOR_TAB), state.coordinatorSessions ?? []),
    workers: workers.map((worker) => agentUsage(worker.agent, worker.sessionId ? [worker.sessionId] : [])),
  };
}

const percent = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "-");
const dollars = (value: number) => `$${value.toFixed(2)}`;

export function usageReport(state: Epic) {
  const { coordinator, workers } = epicUsage(state);
  const agents = [coordinator, ...workers];
  const sum = (key: "calls" | "contextTokens" | "longCalls" | "reloads" | "cost") => agents.reduce((total, agent) => total + agent[key], 0);
  // Only workers' PRs: a coordinator also links PRs it merely looked at.
  const prs = new Set(workers.flatMap((worker) => [...worker.prs])).size;
  const row = (name: string, usage: { calls: number; contextTokens: number; longCalls: number; reloads: number; cost: number }) =>
    [
      name.padEnd(32),
      String(usage.calls).padStart(6),
      (usage.calls ? `${Math.round(usage.contextTokens / usage.calls / 1000)}k` : "-").padStart(8),
      percent(usage.longCalls, usage.calls).padStart(6),
      String(usage.reloads).padStart(8),
      dollars(usage.cost).padStart(10),
    ].join(" ");

  const total = { calls: sum("calls"), contextTokens: sum("contextTokens"), longCalls: sum("longCalls"), reloads: sum("reloads"), cost: sum("cost") };
  const lines = [
    `Epic "${state.epic}": ${dollars(total.cost)} at list prices, ${prs} PRs linked by workers${prs ? `, ${dollars(total.cost / prs)} per PR` : ""}`,
    "",
    ["agent".padEnd(32), "calls".padStart(6), "context".padStart(8), ">200k".padStart(6), "reloads".padStart(8), "cost".padStart(10)].join(" "),
    ...agents.filter((agent) => agent.found).map((agent) => row(agent.agent, agent)),
    row("total", total),
  ];
  const missing = agents.filter((agent) => !agent.found).map((agent) => agent.agent);
  if (missing.length) lines.push("", `No transcript found for: ${missing.join(", ")}`);
  const unpriced = new Set(agents.flatMap((agent) => [...agent.unpriced]));
  if (unpriced.size) lines.push("", `Not in the cost, no price known: ${[...unpriced].join(", ")}`);
  return lines.join("\n");
}
