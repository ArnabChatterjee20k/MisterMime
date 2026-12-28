import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Epic } from "./epics";
import { epicUsage, usageReport } from "./usage";

const config = mkdtempSync(join(tmpdir(), "mime-usage-"));
process.env.CLAUDE_CONFIG_DIR = config;
const project = join(config, "projects", "-repo");

type Tokens = { write?: number; hour?: boolean; read?: number; output?: number; model?: string };
const call = (id: string, minute: number, { write = 0, hour = true, read = 0, output = 0, model = "claude-opus-5-6" }: Tokens) => ({
  type: "assistant",
  timestamp: new Date(Date.UTC(2026, 11, 20, 0, minute)).toISOString(),
  message: {
    id,
    model,
    usage: {
      input_tokens: 0,
      cache_creation_input_tokens: write,
      cache_read_input_tokens: read,
      output_tokens: output,
      cache_creation: { ephemeral_1h_input_tokens: hour ? write : 0, ephemeral_5m_input_tokens: hour ? 0 : write },
    },
  },
});
function transcript(path: string, entries: object[]) {
  mkdirSync(join(project, path, ".."), { recursive: true });
  writeFileSync(join(project, `${path}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
}
const epic = (state: Partial<Epic>): Epic => ({ epic: "waf", repo: "/repo", delivery: "tmux", createdAt: "", workers: {}, ...state });
const worker = (agent: string, sessionId?: string) => ({ agent, sessionId, startedAt: "" });

test("a call logged on several lines counts once, with its last counts, at list prices", () => {
  transcript("once", [call("m1", 0, { write: 100_000, output: 1 }), call("m1", 0, { write: 100_000, output: 10_000 }), call("m2", 1, { read: 250_000 })]);
  const [usage] = epicUsage(epic({ workers: { a: worker("waf-a", "once") } })).workers;

  expect(usage).toMatchObject({ found: true, calls: 2, contextTokens: 350_000, longCalls: 1, reloads: 0 });
  // 100k written for an hour at $8, 10k output at $20, 250k read at $0.20.
  expect(usage!.cost).toBeCloseTo(0.8 + 0.2 + 0.05, 6);
});

test("a reload is a large write after the cache expired: an hour for a session, five minutes for a subagent", () => {
  const pauses = (hour: boolean) => [call("m1", 0, { write: 100_000, hour }), call("m2", 20, { write: 100_000, hour }), call("m3", 90, { write: 100_000, hour }), call("m4", 200, { write: 1000, hour })];
  transcript("main", pauses(true));
  transcript("other", [call("s0", 0, {})]);
  transcript("other/subagents/agent-1", pauses(false));
  const { workers } = epicUsage(epic({ workers: { a: worker("waf-a", "main"), b: worker("waf-b", "other") } }));
  expect(workers.map((usage) => usage.reloads)).toEqual([1, 2]);
});

test("the report covers closed workers, counts each PR once, and names what it could not read or price", () => {
  const link = { type: "pr-link", prUrl: "https://github.com/acme/api/pull/1" };
  transcript("c", [call("c1", 0, { output: 100_000 })]);
  transcript("w", [call("w1", 0, { output: 100_000 }), link, link]);
  transcript("x", [call("x1", 0, { output: 5, model: "claude-unknown-9" })]);
  const report = usageReport(
    epic({
      coordinatorSessions: ["c"],
      closed: [{ ...worker("waf-old", "w"), name: "old", closedAt: "" }],
      workers: { x: worker("waf-x", "x"), gone: worker("waf-gone") },
    }),
  );
  expect(report).toContain('Epic "waf": $4.00 at list prices, 1 PRs linked by workers, $4.00 per PR');
  expect(report).toContain("waf-old");
  expect(report).toContain("No transcript found for: waf-gone");
  expect(report).toContain("no price known: claude-unknown-9");
});
