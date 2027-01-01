import type { Grant } from "./grant";
import type { Membership } from "./membership";

export type AgentRecord = { name: string; createdAt: string; membership: Membership };

// The agents that ever joined, online or not, and the epic each one is in. In the hub.
export interface AgentRecords {
  // Adds the agent if it is new and starts a new sign-in, which ends its earlier ones. The bus and
  // presence get the answer, so providers of one vendor can share it.
  signIn(name: string): Promise<Grant>;
  exists(name: string): Promise<boolean>;
  // Oldest first.
  list(): Promise<AgentRecord[]>;
  saveMembership(name: string, membership: Membership): Promise<void>;
  // Its running session loses access too.
  remove(name: string): Promise<void>;
}
