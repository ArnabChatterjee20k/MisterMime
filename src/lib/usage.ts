import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { agentFor, COORDINATOR_TAB, type Epic } from "./epics";

// What an epic's sessions used, read from the transcripts Claude Code keeps on this machine.

// List prices in dollars per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing
// (December 2026). Calls to a model that is not listed are counted but not priced.
type Price = { input: number; write5m: number; write1h: number; read: number; output: number };
const price = (input: number, read: number): Price => ({ input, write5m: input * 1.25, write1h: input * 2, read, output: input * 5 });
const PRICES: Record<string, Price> = {
  "claude-fable-5-2": price(8, 0.2),
  "claude-fable-5-1": price(10, 0.25),
  "claude-opus-5-6": price(4, 0.2),
  "claude-opus-5-5": price(4, 0.2),
  "claude-opus-5": price(5, 0.5),
  "claude-sonnet-5-6": price(2, 0.1),
  "claude-sonnet-5-5": price(2, 0.1),
  "claude-sonnet-5": price(2, 0.2),
};
const HAIKU = "claude-haiku-5-5";
const HAIKU_SHORT = price(0.1, 0.01);
const HAIKU_LONG = price(0.5, 0.05);

const LONG_CONTEXT = 200_000;
// A cache write this large after the cache expired is the conversation being stored again.
const RELOAD_TOKENS = 60_000;

function priceOf(model: string, context: number) {
  const name = model.replace(/\[.*\]$/, "").replace(/-\d{8}$/, "");
  if (name === HAIKU) return context > 100_000 ? HAIKU_LONG : HAIKU_SHORT;
  return PRICES[name];
}

export type Usage = { calls: number; contextTokens: number; longCalls: number; reloads: number; cost: number; unpriced: Set<string>; prs: Set<string> };
export type AgentUsage = Usage & { agent: string; found: boolean };

type Call = { at: number; model: string; input: number; write5m: number; write1h: number; read: number; output: number };

const empty = (): Usage => ({ calls: 0, contextTokens: 0, longCalls: 0, reloads: 0, cost: 0, unpriced: new Set(), prs: new Set() });

// HOME first, as in epics.ts: Bun's homedir() ignores it.
const projectsDir = () => join(process.env.CLAUDE_CONFIG_DIR || join(process.env.HOME || homedir(), ".claude"), "projects");

// Whether Claude Code can still resume a session: it needs the transcript.
export const hasTranscript = (sessionId: string) => transcripts(sessionId).some((file) => file.endsWith(`${sessionId}.jsonl`));

// A session's transcript, and those of the subagents it started.
function transcripts(sessionId: string) {
  const root = projectsDir();
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((project) => {
    const main = join(root, project, `${sessionId}.jsonl`);
    const subagents = join(root, project, sessionId, "subagents");
    const nested = existsSync(subagents)
      ? readdirSync(subagents, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".jsonl")).map((file) => join(subagents, file))
      : [];
    return [...(existsSync(main) ? [main] : []), ...nested];
  });
}

function addTranscript(usage: Usage, file: string) {
  // One model call is logged on several lines; the last has its final counts.
  const calls = new Map<string, Call>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry?.type === "pr-link" && entry.prUrl) usage.prs.add(entry.prUrl);
    const message = entry?.message;
    if (entry?.type !== "assistant" || !message?.usage || message.model === "<synthetic>") continue;
    const { usage: tokens } = message;
    const write = tokens.cache_creation_input_tokens ?? 0;
    const write1h = tokens.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    calls.set(message.id, {
      at: Date.parse(entry.timestamp),
      model: message.model,
      input: tokens.input_tokens ?? 0,
      write5m: write - write1h,
      write1h,
      read: tokens.cache_read_input_tokens ?? 0,
      output: tokens.output_tokens ?? 0,
    });
  }

  let previous: number | undefined;
  let lifetime = 5 * 60_000;
  for (const call of [...calls.values()].sort((a, b) => a.at - b.at)) {
    const written = call.write5m + call.write1h;
    const context = call.input + written + call.read;
    usage.calls++;
    usage.contextTokens += context;
    if (context > LONG_CONTEXT) usage.longCalls++;
    if (previous !== undefined && call.at - previous > lifetime && written > RELOAD_TOKENS) usage.reloads++;
    if (written) lifetime = (call.write1h ? 60 : 5) * 60_000;
    previous = call.at;

    const rate = priceOf(call.model, context);
    if (!rate) {
      usage.unpriced.add(call.model);
      continue;
    }
    usage.cost +=
      (call.input * rate.input + call.write5m * rate.write5m + call.write1h * rate.write1h + call.read * rate.read + call.output * rate.output) / 1e6;
  }
}

function agentUsage(agent: string, sessionIds: string[]): AgentUsage {
  const usage = empty();
  const files = sessionIds.flatMap(transcripts);
  for (const file of files) addTranscript(usage, file);
  return { agent, found: files.length > 0, ...usage };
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
