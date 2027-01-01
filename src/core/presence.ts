import type { Connection, Log, Watch } from "./bus";
import type { Grant } from "./grant";

// Who is on the bus right now, and what each one says about itself.
export type PresenceStatus = "online" | "idle" | "working";

export type EpicRole = "coordinator" | "worker";

export type PresenceMeta = { harness: string; cwd: string; pid: number; epic?: string; role?: EpicRole };

export type PresenceEntry = { name: string; status: string; meta: Partial<PresenceMeta>; updatedAt: string };

// In the hub.
export interface PresenceServer {
  // Lets an agent that just signed in show that it is here. `account` is what AgentRecords.signIn gave.
  grant(name: string, account: Grant): Promise<Grant>;
  // A fresh grant for one that is about to expire. Rejects when the agent has signed in again since.
  renew(name: string, grant: Grant): Promise<Grant>;
  // Lets the dashboard see agents come and go.
  watchGrant(): Promise<Grant>;
  // Everyone who is here, by name.
  list(): Promise<Map<string, PresenceEntry>>;
}

export type Announcement = { name: string; status: PresenceStatus; meta: PresenceMeta };

// In each agent's MCP process. The agent counts as gone when the connection closes or the process ends.
export interface PresenceClient {
  // `renew` asks the hub for a fresh grant; the provider decides when.
  announce(grant: Grant, as: Announcement, on: { renew: (grant: Grant) => Promise<Grant>; log: Log }): Promise<Connection>;
}

// In the dashboard. It doesn't reconnect: `lost` says that it broke.
export interface PresenceWatcher {
  watch(grant: Grant, on: { presence: (entry: PresenceEntry, online: boolean) => void; lost: (error: unknown) => void }): Watch;
}
