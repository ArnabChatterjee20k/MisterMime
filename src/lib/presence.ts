import { Query } from "node-appwrite";
import type { AppwriteServer, WebClient, WebSdk } from "./appwrite";
import { nameFor } from "./agents";

export type PresenceStatus = "online" | "idle" | "working";

// The name rides along so live views follow a rename without asking the hub.
export type PresenceMeta = { name: string; harness: string; cwd: string; pid: number };

export type PresenceEntry = { id: string; name: string; status: string; meta: Partial<PresenceMeta>; updatedAt: string };

export type RawPresence = { userId: string; status?: string; metadata?: Record<string, unknown>; $updatedAt: string };

export const toEntry = (raw: RawPresence): PresenceEntry | null => {
  const fallback = nameFor(raw.userId);
  if (!fallback) return null;
  const name = typeof raw.metadata?.name === "string" ? raw.metadata.name : fallback;
  return { id: raw.userId, name, status: raw.status ?? "online", meta: (raw.metadata ?? {}) as Partial<PresenceMeta>, updatedAt: raw.$updatedAt };
};

// Agent side. The record is tied to the Realtime socket: Appwrite deletes it the moment the agent's
// process exits, and the SDK re-sends it after a brief reconnect. The client must authenticate with a
// JWT (see createCredentials).
export async function announce(sdk: WebSdk, client: WebClient, userId: string, status: PresenceStatus, meta: PresenceMeta) {
  const realtime = new sdk.Realtime(client);
  let current = { status, meta };
  const update = (next: { status?: PresenceStatus; meta?: Partial<PresenceMeta> }) => {
    current = { status: next.status ?? current.status, meta: { ...current.meta, ...next.meta } };
    return realtime.upsertPresence({
      presenceId: userId,
      status: current.status,
      metadata: current.meta,
      permissions: [sdk.Permission.read(sdk.Role.users())],
    });
  };
  await update({});
  return { realtime, update };
}

// Presence is read on demand, keyed by agent id. Nothing central watches it: live views such as the hub page subscribe
// to the Realtime `presences` channel themselves.
export async function listPresence(server: AppwriteServer) {
  const entries = new Map<string, PresenceEntry>();
  const { presences } = await server.presences.list({ queries: [Query.limit(100)] });
  for (const raw of presences as unknown as RawPresence[]) {
    const entry = toEntry(raw);
    if (entry) entries.set(entry.id, entry);
  }
  return entries;
}
