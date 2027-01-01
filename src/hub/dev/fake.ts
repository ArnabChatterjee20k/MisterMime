import type { Envelope } from "../../core/envelope";
import type { AgentStatus } from "../../core/hub";
import { toMembership } from "../../core/membership";
import type { PresenceMeta } from "../../core/presence";
import type { Account } from "../../core/owners";
import type { Backend, LiveHandlers } from "../ui/backend";
import type { Scenario } from "./scenarios";

export const FAKE_KEY = "fake-key-not-real";

// What a test, or you in the browser console, can make happen on the bus: `mimeDev.message({ ... })`.
export type FakeControls = {
  message: (message: Pick<Envelope, "from" | "body"> & Partial<Envelope>) => void;
  // A name the bus doesn't know yet joins it.
  presence: (name: string, status: "online" | "idle" | "working" | "offline", meta?: Partial<PresenceMeta>) => void;
  // `false` drops every live connection and refuses new ones. As on the real bus, what happens meanwhile
  // isn't replayed: the page has to read it.
  connected: (on: boolean) => void;
  // Every request to the hub fails.
  failing: (on: boolean) => void;
  // `false`: requests get no answer at all, as when the network drops silently.
  answering: (on: boolean) => void;
  // How many live connections are open, and how many were ever tried.
  connections: () => { open: number; tried: number };
  agents: () => string[];
};

// An in-memory bus with the hub's behaviour (hub/api.ts). Like the real one, it answers a sent
// message with its envelope, and also delivers it through the live connection if there is one.
export function fakeBus(scenario: Scenario, now: number): { backend: Backend; controls: FakeControls } {
  let { agents, messages } = scenario.bus(now);
  let account: Account | null = scenario.account === undefined ? { email: "owner@example.com", owner: true } : scenario.account;
  let connected = scenario.connected ?? true;
  let failing = scenario.failing ?? false;
  const listeners = new Set<LiveHandlers>();
  let answering = true;
  let tried = 0;
  let sent = 0;

  const request = async <T>(answer: () => T): Promise<T> => {
    await new Promise((resolve) => setTimeout(resolve, scenario.latency ?? 0));
    if (!answering) return new Promise(() => {});
    if (failing) throw new Error("The hub answered 500");
    return answer();
  };
  const mustExist = (name: string) => {
    if (!agents.some((agent) => agent.name === name)) throw new Error(`No agent named "${name}"`);
  };
  const broadcast = (tell: (on: LiveHandlers) => void) => {
    listeners.forEach(tell);
  };

  const deliver = (message: Pick<Envelope, "from" | "body"> & Partial<Envelope>) => {
    const envelope: Envelope = {
      id: `live-${++sent}`,
      to: "you",
      thread: "direct",
      intent: "ask",
      ts: new Date().toISOString(),
      ...message,
    };
    messages = [...messages, envelope];
    broadcast((on) => on.message(envelope));
    return envelope;
  };

  const backend: Backend = {
    auth: {
      current: async () => account,
      signIn: async (email, password) => {
        if (password === "wrong") throw new Error("Invalid credentials. Please check the email and password.");
        account = { email, owner: true };
      },
      signOut: async () => {
        account = null;
      },
    },
    hub: {
      agents: () => request(() => agents),
      messages: () => request(() => messages),
      send: (input) =>
        request(() => {
          if (!input.body.trim()) throw new Error("Both to and body are required");
          if (input.to !== "*") mustExist(input.to);
          const { to, intent = "ask", thread = "direct" } = input;
          return deliver({ from: "you", to, intent, thread, body: input.body.trim() });
        }),
      remove: (name) =>
        request(() => {
          mustExist(name);
          agents = agents.filter((agent) => agent.name !== name);
        }),
      key: () => request(() => FAKE_KEY),
      live: (on) => {
        let closed = false;
        tried++;
        // It asks the hub for access first, so it fails when the hub does.
        request(() => {
          if (!connected) throw new Error("No live connection");
        }).then(
          async () => {
            if (scenario.connecting) await new Promise((resolve) => setTimeout(resolve, scenario.connecting));
            if (closed) return;
            listeners.add(on);
            on.open();
          },
          (error) => !closed && on.lost(error),
        );
        return () => {
          closed = true;
          listeners.delete(on);
        };
      },
    },
  };

  const controls: FakeControls = {
    message: (message) => void deliver(message),
    presence: (name, status, meta) => {
      const online = status !== "offline";
      const before = agents.find((agent) => agent.name === name);
      const entry = {
        name,
        status: online ? status : "online",
        // An agent that comes back publishes its epic and role again.
        meta: {
          harness: "Claude Code",
          ...before?.presence?.meta,
          ...(before?.epic ? { epic: before.epic } : {}),
          ...(before?.role ? { role: before.role } : {}),
          ...meta,
        },
        updatedAt: new Date().toISOString(),
      };
      const next: AgentStatus = { name, online, presence: online ? entry : null, ...toMembership(entry.meta) };
      agents = before ? agents.map((agent) => (agent.name === name ? next : agent)) : [...agents, next];
      broadcast((on) => on.presence(entry, online));
    },
    connected: (on) => {
      connected = on;
      if (on) return;
      const dropped = [...listeners];
      listeners.clear();
      for (const listener of dropped) listener.lost(new Error("Connection lost"));
    },
    failing: (on) => {
      failing = on;
    },
    answering: (on) => {
      answering = on;
    },
    connections: () => ({ open: listeners.size, tried }),
    agents: () => agents.map((agent) => agent.name),
  };
  return { backend, controls };
}

// Keeps the page busy while you look at it: agents change status and report to each other.
export function simulate(bus: FakeControls) {
  let step = 0;
  setInterval(() => {
    const names = bus.agents();
    if (names.length < 2) return;
    const from = names[(step * 7) % names.length]!;
    const to = names[(step * 7 + 3) % names.length]!;
    bus.presence(from, step % 2 ? "idle" : "working");
    if (from !== to) bus.message({ from, to, intent: "report", body: `Update ${++step}: still going, nothing blocked.` });
    else step++;
  }, 2000);
}
