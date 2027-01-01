import type { Envelope } from "../../core/envelope";
import type { AgentStatus } from "../../core/hub";
import { toMembership } from "../../core/membership";
import type { EpicRole, PresenceStatus } from "../../core/presence";
import type { Account } from "../../core/owners";

// Invented data for the local dashboard and its browser tests. This repo is public: never paste real
// agent names, messages, emails or keys here. Nothing is random, and every time is relative to `now`, so
// the same clock always gives the same page.
export type Scenario = {
  about: string;
  bus: (now: number) => Bus;
  // Who is signed in; null for nobody. Left out: an owner.
  account?: Account | null;
  // How long each request to the hub takes, in milliseconds.
  latency?: number;
  // How much longer the live connection takes to open, in milliseconds.
  connecting?: number;
  failing?: boolean;
  connected?: boolean;
};
export type Bus = { agents: AgentStatus[]; messages: Envelope[] };

const MINUTE = 60 * 1000;

type Place = { epic?: string; role?: EpicRole };

function agent(now: number, name: string, status: PresenceStatus | "offline", place: Place = {}): AgentStatus {
  if (status === "offline") return { name, online: false, presence: null, ...toMembership(place) };
  const meta = { harness: "Claude Code", cwd: `/home/dev/${place.epic ?? name}`, pid: 1000 + name.length, ...place };
  return { name, online: true, presence: { name, status, meta, updatedAt: new Date(now - MINUTE).toISOString() }, ...toMembership(place) };
}

type Line = [minutesAgo: number, from: string, to: string, body: string, extra?: Partial<Pick<Envelope, "intent" | "thread">>];

function conversation(now: number, lines: Line[]): Envelope[] {
  return lines
    .map(([minutesAgo, from, to, body, extra], index) => ({
      // Differs between scenarios, as they share what the browser stores by id.
      id: `${from}-${minutesAgo}-${index}`,
      from,
      to,
      body,
      thread: "direct",
      intent: "report" as const,
      ts: new Date(now - minutesAgo * MINUTE).toISOString(),
      ...extra,
    }))
    .sort((a, b) => a.ts.localeCompare(b.ts));
}

const STATUSES: PresenceStatus[] = ["working", "working", "idle", "online"];

// A coordinator and its workers, all online.
function epic(now: number, name: string, tasks: string[]): AgentStatus[] {
  return [
    agent(now, `${name}-coordinator`, "working", { epic: name, role: "coordinator" }),
    ...tasks.map((task, index) => agent(now, `${name}-${task}`, STATUSES[index % STATUSES.length]!, { epic: name, role: "worker" })),
  ];
}

const ATLAS = ["tiles", "search", "routing"];
// 28 workers, the largest epic the layout has to hold.
const HARBOR = [
  "auth", "billing", "cache", "charts", "cron", "docs", "email", "exports", "feeds", "filters",
  "forms", "icons", "imports", "invites", "jobs", "limits", "locales", "logs", "media", "metrics",
  "queues", "quotas", "roles", "sessions", "tables", "themes", "uploads", "webhooks",
];
const LANTERN = ["parser", "printer"];

function oneEpic(now: number): Bus {
  return {
    agents: epic(now, "atlas", ATLAS),
    messages: conversation(now, [
      [42, "you", "atlas-coordinator", "Please make the map page load faster.", { intent: "delegate" }],
      [40, "atlas-coordinator", "you", "Splitting it in three: tiles, search and routing."],
      [38, "atlas-coordinator", "atlas-tiles", "Load only the tiles in view.", { intent: "delegate", thread: "tiles" }],
      [37, "atlas-coordinator", "atlas-search", "Search as you type, without a reload.", { intent: "delegate", thread: "search" }],
      [12, "atlas-search", "atlas-routing", "I changed the place type. Can you use the new one?", { intent: "ask", thread: "search" }],
      [8, "atlas-routing", "atlas-search", "Yes, switching now.", { thread: "search" }],
      [4, "atlas-tiles", "atlas-coordinator", "Tiles load in view only. The page opens in half the time.", { intent: "done", thread: "tiles" }],
      [2, "atlas-coordinator", "you", "Tiles are finished, search and routing are close."],
    ]),
  };
}

function severalEpics(now: number): Bus {
  const atlas = oneEpic(now);
  return {
    agents: [
      ...atlas.agents,
      ...epic(now, "harbor", HARBOR),
      ...epic(now, "lantern", LANTERN),
      agent(now, "notes-main", "idle"),
      agent(now, "sandbox-main", "offline"),
    ],
    messages: [
      ...atlas.messages,
      ...conversation(now, [
        [30, "harbor-coordinator", "*", "The shared table component is merged. Please rebase."],
        [9, "harbor-tables", "harbor-coordinator", "Sorting works in every table.", { intent: "done", thread: "tables" }],
        [7, "harbor-charts", "harbor-metrics", "Which unit do you send, seconds or milliseconds?", { intent: "ask", thread: "charts" }],
        [6, "harbor-metrics", "harbor-charts", "Milliseconds.", { thread: "charts" }],
        [5, "harbor-coordinator", "you", "Should exports include archived rows?", { intent: "needs_decision", thread: "exports" }],
        [3, "lantern-parser", "lantern-printer", "The tree has a new node for comments.", { thread: "tree" }],
      ]).map((message) => ({ ...message, id: `more-${message.id}` })),
    ].sort((a, b) => a.ts.localeCompare(b.ts)),
  };
}

function someOffline(now: number): Bus {
  const { agents, messages } = oneEpic(now);
  const stopped = ["atlas-search", "atlas-routing"];
  const stop = (a: AgentStatus): AgentStatus => ({ ...a, online: false, presence: null });
  return {
    agents: [
      ...agents.map((a) => (stopped.includes(a.name) ? stop(a) : a)),
      ...epic(now, "lantern", LANTERN).map(stop),
      agent(now, "notes-main", "offline"),
      agent(now, "sandbox-main", "offline"),
    ],
    messages,
  };
}

function needsYou(now: number): Bus {
  return {
    agents: [...epic(now, "atlas", ATLAS), agent(now, "notes-main", "idle")],
    messages: conversation(now, [
      [25, "atlas-search", "you", "Can I drop support for the old search links?", { intent: "needs_decision", thread: "old-links" }],
      [20, "you", "atlas-search", "Approved.", { thread: "old-links" }],
      [9, "atlas-coordinator", "you", "Two ways to cache tiles: on disk or in memory. I recommend memory. OK?", { intent: "needs_decision", thread: "cache" }],
      [6, "atlas-routing", "you", "I can't reach the sample map server, so I can't test routes.", { intent: "blocked" }],
      [3, "notes-main", "you", "Do you want the summary in English only?", { intent: "ask" }],
    ]),
  };
}

const CODE = `Here is the new loader:

\`\`\`ts
export async function loadTiles(view: View, signal: AbortSignal): Promise<Tile[]> {
  const wanted = tilesIn(view).filter((tile) => !cache.has(tile.key));
  const loaded = await Promise.all(wanted.map((tile) => fetchTile(tile, { signal, priority: tile.distanceFromCenter < 2 ? "high" : "low" })));
  for (const tile of loaded) cache.set(tile.key, tile);
  return tilesIn(view).map((tile) => cache.get(tile.key)!);
}
\`\`\`

Run it with \`bun run tiles --zoom 12\`.`;

function longMessages(now: number): Bus {
  const paragraph =
    "The page asked for every tile of the map at once, so the first paint waited for hundreds of requests. " +
    "It now asks for the tiles in view, then for their neighbours, and cancels what you scrolled past. ";
  return {
    agents: [...epic(now, "atlas", ATLAS), agent(now, "a-very-long-agent-name-32-letters", "working")],
    messages: conversation(now, [
      [12, "you", "atlas-tiles", "What did you change, and why?"],
      [11, "atlas-tiles", "you", `${paragraph.repeat(4)}\n\n${paragraph.repeat(3)}`],
      [9, "atlas-tiles", "you", CODE],
      [7, "atlas-tiles", "you", `Trace: https://example.com/traces/${"0123456789abcdef".repeat(12)}`],
      [5, "a-very-long-agent-name-32-letters", "you", "- one\n- two\n- three\n\n| name | time |\n|---|---|\n| before | 4.1 s |\n| after | 1.9 s |"],
    ]),
  };
}

// A day of work in one epic: many progress reports around the few messages that matter.
function progressReports(now: number): Bus {
  const updates = (from: string, to: string, startedAgo: number, steps: string[]) =>
    steps.map((step, index): Line => [startedAgo - index * 6, from, to, step]);
  return {
    agents: epic(now, "atlas", ATLAS),
    messages: conversation(now, [
      [1500, "you", "atlas-tiles", "Please make the first paint of the map faster.", { intent: "delegate" }],
      [1495, "atlas-tiles", "you", "Started. I'll measure it first."],
      ...updates("atlas-tiles", "you", 1480, ["Measured: 4.1 s.", "The page asks for every tile at once.", "Loading only the tiles in view.", "Tests pass."]),
      [1400, "atlas-tiles", "you", "First paint went from **4.1 s to 1.9 s**.\n\n- only the tiles in view load first\n- neighbours load after them", { intent: "done" }],
      ...updates("atlas-search", "atlas-coordinator", 300, ["Reading the old search code.", "Index built.", "Results are ranked."]),
      ...updates("atlas-tiles", "atlas-coordinator", 220, ["Trying a memory cache.", "Memory cache works.", "Trying a disk cache.", "Disk cache works.", "Compared both."]),
      [180, "atlas-tiles", "you", "May I keep tiles in memory only?\n\n| cache | second visit |\n|---|---|\n| memory | 0.3 s |\n| disk | 0.8 s |", { intent: "needs_decision", thread: "cache" }],
      ...updates("atlas-tiles", "atlas-coordinator", 170, ["Cleaning up while I wait.", "Removed the old `loadAll()`.", "Docs are updated."]),
      [90, "atlas-tiles", "you", "I can't run the browser tests: the sample map server is down.", { intent: "blocked", thread: "server" }],
      ...updates("atlas-tiles", "atlas-coordinator", 60, ["Unit tests pass.", "Checked it on a phone.", "Pushed the branch."]),
    ]),
  };
}

// More than the real hub returns at once (50): a page that stays open keeps collecting messages.
function longHistory(now: number): Bus {
  const workers = ATLAS.map((task) => `atlas-${task}`);
  const lines = Array.from({ length: 400 }, (_, index): Line => {
    const worker = workers[index % workers.length]!;
    const minutesAgo = (400 - index) * 2;
    const number = index + 1;
    if (index % 4 === 0) return [minutesAgo, "you", worker, `Question ${number}: how is it going?`, { intent: "ask" }];
    if (index % 4 === 1) return [minutesAgo, worker, "atlas-coordinator", `Update ${number}: tests pass.`];
    return [minutesAgo, worker, "you", `Update ${number}: step ${number} is finished.`];
  });
  return { agents: epic(now, "atlas", ATLAS), messages: conversation(now, lines) };
}

// More agents than one page of Appwrite's lists holds: offline ones from finished epics first, then two
// running epics and two agents outside them.
function manyAgents(now: number): Bus {
  const finished = ["meadow", "quartz", "willow", "ember"].flatMap((name) =>
    epic(now, name, HARBOR).map((a): AgentStatus => ({ ...a, online: false, presence: null })),
  );
  return {
    agents: [
      ...finished,
      ...epic(now, "atlas", ATLAS),
      ...epic(now, "lantern", LANTERN),
      agent(now, "notes-main", "idle"),
      agent(now, "sandbox-main", "offline"),
    ],
    messages: oneEpic(now).messages,
  };
}

const HOUR = 60;
const DAY = 24 * HOUR;

// One epic is running. Of the two with nobody online, one still waits for an answer from today. "harbor-forms"
// was removed from the bus.
function oldRequests(now: number): Bus {
  const offline = (name: string) => epic(now, name, ["parser", "printer"]).map((a): AgentStatus => ({ ...a, online: false, presence: null }));
  return {
    agents: [...epic(now, "atlas", ATLAS), ...offline("lantern"), ...offline("meadow")],
    messages: conversation(now, [
      [20 * DAY, "meadow-parser", "you", "Should the parser accept tabs?", { intent: "ask" }],
      [19 * DAY, "meadow-coordinator", "you", "Merge the parser before the printer?", { intent: "needs_decision", thread: "merge-order" }],
      [12 * DAY, "harbor-forms", "you", "Which form library do we use?", { intent: "ask" }],
      [3 * DAY, "atlas-search", "you", "I can't reach the test index.", { intent: "blocked", thread: "index" }],
      [5 * HOUR, "lantern-printer", "you", "Should wide tables wrap or scroll?", { intent: "ask", thread: "tables" }],
      [2 * HOUR, "harbor-forms", "you", "May I drop the old form?", { intent: "needs_decision" }],
      [12, "atlas-coordinator", "you", "Ship the new tiles today? I recommend yes.", { intent: "needs_decision", thread: "release" }],
    ]),
  };
}

const nothing = (): Bus => ({ agents: [], messages: [] });

export const SCENARIOS: Record<string, Scenario> = {
  empty: { about: "nobody has joined the bus", bus: nothing },
  epic: { about: "one epic: a coordinator and three workers", bus: oneEpic },
  epics: { about: "three epics, one with 28 workers, and two agents outside them", bus: severalEpics },
  offline: { about: "one epic with two workers offline, one with nobody online, and two offline agents outside them", bus: someOffline },
  many: { about: "over 100 agents: four epics that are offline, two running ones, and two agents outside them", bus: manyAgents },
  needs: { about: "a decision, a blocked worker and a question wait for you; one decision is answered", bus: needsYou },
  "old-needs": { about: "requests from today and from weeks ago, in a running epic, two with nobody online, and from a removed agent", bus: oldRequests },
  long: { about: "long messages, code, a long link and a long agent name", bus: longMessages },
  progress: { about: "a day of progress reports around a result, a decision and a blocker", bus: progressReports },
  history: { about: "400 messages", bus: longHistory },
  slow: { about: "each request takes 3 seconds", bus: oneEpic, latency: 3000 },
  connecting: { about: "the live connection opens 3 seconds after the page has loaded", bus: oneEpic, connecting: 3000 },
  errors: { about: "every request to the hub fails", bus: oneEpic, failing: true },
  disconnected: { about: "no live connection: the page says so and keeps trying", bus: oneEpic, connected: false },
  "signed-out": { about: 'the sign-in screen; any password works, except "wrong"', bus: oneEpic, account: null },
  "not-owner": { about: "signed in without access", bus: oneEpic, account: { email: "guest@example.com", owner: false } },
};
