import type { Intent } from "./envelope";
import type { Membership } from "./membership";
import type { PresenceEntry } from "./presence";

// What the hub's API takes and answers, whoever calls it: the CLI, an agent's MCP process or the dashboard.

// The epic and role are known for offline agents too; presence is not.
export type AgentStatus = { name: string; online: boolean; presence: PresenceEntry | null } & Membership;

// Without the epic and role (an older MCP process), what the hub stored stays as it is.
export type ConnectInput = { name: string; pid: number } & Partial<Membership>;

export type SendInput = { to: string; body: string; intent?: Intent; thread?: string; epic?: string };
