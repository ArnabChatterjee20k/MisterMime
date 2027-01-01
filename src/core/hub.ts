import type { AgentRecords } from "./agents";
import type { BusServer } from "./bus";
import type { Intent } from "./envelope";
import type { Grant } from "./grant";
import type { Membership } from "./membership";
import type { OwnerCheck } from "./owners";
import type { PresenceEntry, PresenceServer } from "./presence";

// What the hub's API takes and answers, whoever calls it: the CLI, an agent's MCP process or the dashboard.

// The epic and role are known for offline agents too; presence is not.
export type AgentStatus = { name: string; online: boolean; presence: PresenceEntry | null } & Membership;

// Without the epic and role (an older MCP process), what the hub stored stays as it is.
export type ConnectInput = { name: string; pid: number } & Partial<Membership>;

export type SendInput = { to: string; body: string; intent?: Intent; thread?: string; epic?: string };

// The agent's name, which may have a suffix, and what gets it onto the bus.
export type ConnectResponse = { name: string; bus: Grant; presence: Grant };

// Where people sign in. Public.
export type SignInConfig = { signIn: Grant };

// What the dashboard needs to receive live updates.
export type Access = { bus: Grant; presence: Grant };

// Renewing access to presence: an agent sends the grant that is about to expire.
export type Renewal = { presence: Grant };

// A hub and the machines on its bus update at different times. Before grants, each answer carried one
// vendor's fields side by side; these translate, so a deploy doesn't cut off sessions that are running.
// Remove both, and what implements them, one release after grants.
export interface OldMachines {
  connect(answer: ConnectResponse): object;
  access(answer: Access): object;
  // The grant in a request without one, if the request is from an old machine.
  renewal(body: Record<string, unknown>): Grant | null;
  renewed(grant: Grant): object;
}
export interface OldHub {
  connected(body: Record<string, unknown>): ConnectResponse;
  renewal(grant: Grant): object;
  renewed(body: Record<string, unknown>, grant: Grant): Grant;
}

// What the hub is made of.
export type HubProviders = {
  agents: AgentRecords;
  bus: BusServer;
  presence: PresenceServer;
  owners: OwnerCheck;
  oldMachines?: OldMachines;
};
