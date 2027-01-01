import type { PresenceEntry, PresenceMeta } from "../../core/presence";

// How MisterMime's agents and people appear in the user's Appwrite project. No SDK, Node or server
// dependencies: the hub, each agent's MCP process and the dashboard all read the same records.

// Agents are Appwrite users in the user's own project. The prefix and label keep them apart from
// the project's real users.
export const AGENT_ID_PREFIX = "mm-";
export const AGENT_LABEL = "mistermime";

// People with this label can sign in to the dashboard. Labels are alphanumeric only.
export const OWNER_LABEL = "mimeowner";

export const userIdFor = (name: string) => AGENT_ID_PREFIX + name;

export const nameFor = (userId: string) => (userId.startsWith(AGENT_ID_PREFIX) ? userId.slice(AGENT_ID_PREFIX.length) : null);

// The JWT the hub hands out lasts an hour, so holders refresh it well before then.
export const JWT_SECONDS = 3600;
export const JWT_REFRESH_MS = 45 * 60 * 1000;

export type RawPresence = { userId: string; status?: string; metadata?: Record<string, unknown>; $updatedAt: string };

export function toPresenceEntry(raw: RawPresence): PresenceEntry | null {
  const name = nameFor(raw.userId);
  if (!name) return null;
  return { name, status: raw.status ?? "online", meta: (raw.metadata ?? {}) as Partial<PresenceMeta>, updatedAt: raw.$updatedAt };
}
