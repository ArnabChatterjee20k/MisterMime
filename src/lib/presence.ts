import type { AppwriteServer, WebClient, WebSdk } from "./appwrite";
import { nameFor, userIdFor } from "./agents";
import { listAll } from "./pages";

export type PresenceStatus = "online" | "idle" | "working";

export type EpicRole = "coordinator" | "worker";

export type PresenceMeta = { harness: string; cwd: string; pid: number; epic?: string; role?: EpicRole };

export type PresenceEntry = { name: string; status: string; meta: Partial<PresenceMeta>; updatedAt: string };

export type RawPresence = { userId: string; status?: string; metadata?: Record<string, unknown>; $updatedAt: string };

export const toEntry = (raw: RawPresence): PresenceEntry | null => {
  const name = nameFor(raw.userId);
  if (!name) return null;
  return { name, status: raw.status ?? "online", meta: (raw.metadata ?? {}) as Partial<PresenceMeta>, updatedAt: raw.$updatedAt };
};

// Agent side. The record is tied to the Realtime socket: Appwrite deletes it the moment the agent's
// process exits, and the SDK re-sends it after a brief reconnect. The client must authenticate with a
// JWT (see createCredentials).
export async function announce(sdk: WebSdk, client: WebClient, name: string, status: PresenceStatus, meta: PresenceMeta) {
  const realtime = new sdk.Realtime(client);
  const update = (next: PresenceStatus) =>
    realtime.upsertPresence({
      presenceId: userIdFor(name),
      status: next,
      metadata: meta,
      permissions: [sdk.Permission.read(sdk.Role.users())],
    });
  await update(status);
  return { realtime, setStatus: update };
}

// Presence is read on demand. Nothing central watches it: live views such as the hub page subscribe
// to the Realtime `presences` channel themselves.
export async function listPresence(server: AppwriteServer) {
  const entries = new Map<string, PresenceEntry>();
  const presences = await listAll(async (queries) => (await server.presences.list({ queries })).presences);
  for (const raw of presences as unknown as RawPresence[]) {
    const entry = toEntry(raw);
    if (entry) entries.set(entry.name, entry);
  }
  return entries;
}
