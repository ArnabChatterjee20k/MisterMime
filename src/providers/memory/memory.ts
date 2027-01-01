import type { AgentRecord, AgentRecords } from "../../core/agents";
import type { BusClient, BusServer, BusWatcher } from "../../core/bus";
import type { Envelope } from "../../core/envelope";
import { dataOf, type Grant } from "../../core/grant";
import { HUB_NAME } from "../../core/names";
import type { OwnerCheck } from "../../core/owners";
import type { PresenceClient, PresenceEntry, PresenceServer, PresenceWatcher } from "../../core/presence";

const MEMORY = "memory";

// Which sign-in a grant came from. A later sign-in, or removing the agent, ends it.
type Pass = { name: string; signIn: number };

// A whole bus in this process: every side of agents, messages and presence, on shared data. For tests, to
// run the hub and its agents without a network, and the shortest example of what a provider has to do.
export function memoryProviders() {
  const agents = new Map<string, AgentRecord>();
  const signIns = new Map<string, number>();
  const here = new Map<string, PresenceEntry>();
  const sent: Envelope[] = [];
  const listeners = new Map<string, (message: Envelope) => void>();
  const missed = new Map<string, Envelope[]>();
  const messageWatchers = new Set<(message: Envelope) => void>();
  const presenceWatchers = new Set<(entry: PresenceEntry, online: boolean) => void>();
  let counter = 0;

  // A copy each time, as if it had travelled as JSON.
  const grantOf = (data: unknown): Grant => ({ provider: MEMORY, data: structuredClone(data) });
  const passOf = (grant: Grant) => {
    const pass = dataOf<Pass>(grant, MEMORY);
    if (signIns.get(pass.name) !== pass.signIn) throw new Error(`"${pass.name}" is no longer signed in with this grant`);
    return pass;
  };
  const show = (entry: PresenceEntry, online: boolean) => {
    for (const watcher of presenceWatchers) watcher(structuredClone(entry), online);
  };

  const agentRecords: AgentRecords = {
    async signIn(name) {
      if (!agents.has(name)) agents.set(name, { name, createdAt: new Date().toISOString(), membership: { epic: null, role: null } });
      signIns.set(name, ++counter);
      return grantOf({ name, signIn: counter });
    },
    exists: async (name) => agents.has(name),
    list: async () => structuredClone([...agents.values()]),
    async saveMembership(name, membership) {
      const agent = agents.get(name);
      if (!agent) throw new Error(`No agent named "${name}"`);
      agent.membership = { ...membership };
    },
    async remove(name) {
      agents.delete(name);
      signIns.delete(name);
      missed.delete(name);
    },
  };

  const bus: BusServer = {
    grant: async (_name, account) => grantOf(passOf(account)),
    watchGrant: async () => grantOf(null),
    async deliver(message, { agents: names, everyone }) {
      sent.push(structuredClone(message));
      const recipients = everyone ? [...agents.keys(), HUB_NAME] : names;
      for (const name of recipients) {
        if (name === HUB_NAME) for (const watcher of messageWatchers) watcher(structuredClone(message));
        else if (listeners.has(name)) listeners.get(name)!(structuredClone(message));
        else missed.set(name, [...(missed.get(name) ?? []), structuredClone(message)]);
      }
    },
    history: async (limit) => structuredClone(sent.slice(-limit)),
  };

  const busClient: BusClient = {
    async connect(grant, { message }) {
      const { name } = passOf(grant);
      listeners.set(name, message);
      for (const earlier of missed.get(name) ?? []) message(earlier);
      missed.delete(name);
      return {
        async close() {
          if (listeners.get(name) === message) listeners.delete(name);
        },
      };
    },
  };

  const presence: PresenceServer = {
    grant: async (_name, account) => grantOf(passOf(account)),
    renew: async (_name, grant) => grantOf(passOf(grant)),
    watchGrant: async () => grantOf(null),
    list: async () => new Map(structuredClone([...here])),
  };

  const presenceClient: PresenceClient = {
    async announce(grant, { name, status, meta }) {
      passOf(grant);
      const entry: PresenceEntry = { name, status, meta: { ...meta }, updatedAt: new Date().toISOString() };
      here.set(name, entry);
      show(entry, true);
      return {
        async close() {
          if (here.get(name) !== entry) return;
          here.delete(name);
          show(entry, false);
        },
      };
    },
  };

  const busWatcher: BusWatcher = {
    watch(_grant, on) {
      messageWatchers.add(on.message);
      return { ready: Promise.resolve(), close: () => void messageWatchers.delete(on.message) };
    },
  };
  const presenceWatcher: PresenceWatcher = {
    watch(_grant, on) {
      presenceWatchers.add(on.presence);
      return { ready: Promise.resolve(), close: () => void presenceWatchers.delete(on.presence) };
    },
  };

  // Nobody can sign in to the dashboard here; machines use the bus key.
  const owners: OwnerCheck = { signInGrant: () => grantOf(null), isOwner: async () => false };

  return {
    hub: { agents: agentRecords, bus, presence, owners },
    machine: { busClient, presenceClient },
    browser: { busWatcher, presenceWatcher },
  };
}
