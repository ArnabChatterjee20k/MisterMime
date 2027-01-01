import type { PresenceEntry, PresenceMeta, PresenceStatus } from "../core/presence";
import { toPresenceEntry, userIdFor, type RawPresence } from "../providers/appwrite/records";
import type { AppwriteServer, WebClient, WebSdk } from "./appwrite";
import { listAll } from "./pages";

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
    const entry = toPresenceEntry(raw);
    if (entry) entries.set(entry.name, entry);
  }
  return entries;
}
