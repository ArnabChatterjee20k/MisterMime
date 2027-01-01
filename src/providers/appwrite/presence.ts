import type { PresenceEntry, PresenceServer } from "../../core/presence";
import { dataOf } from "../../core/grant";
import { hubJwt, jwtFor, sessionOf } from "./accounts";
import { APPWRITE, type RealtimeData, type WatchData } from "./grants";
import { listAll } from "./pages";
import { toPresenceEntry, type RawPresence } from "./records";
import type { AppwriteProject } from "./server";

// Appwrite Presences. Each record is tied to the agent's Realtime socket: Appwrite deletes it the moment
// the agent's process exits. Nothing central watches it: the hub reads it on demand, and the dashboard
// subscribes by itself.
export const appwritePresence = ({ server, endpoint, projectId }: Pick<AppwriteProject, "server" | "endpoint" | "projectId">): PresenceServer => {
  const grantFor = async (name: string, sessionId: string) => {
    const data: RealtimeData = { endpoint, projectId, sessionId, jwt: await jwtFor(server, name, sessionId) };
    return { provider: APPWRITE, data };
  };
  return {
    grant: async (name, account) => grantFor(name, (await sessionOf(server, name, account)).sessionId),
    renew: async (name, grant) => grantFor(name, dataOf<RealtimeData>(grant, APPWRITE).sessionId),

    async watchGrant() {
      const data: WatchData = { endpoint, projectId, jwt: await hubJwt(server) };
      return { provider: APPWRITE, data };
    },

    async list() {
      const entries = new Map<string, PresenceEntry>();
      const presences = await listAll(async (queries) => (await server.presences.list({ queries })).presences);
      for (const raw of presences as unknown as RawPresence[]) {
        const entry = toPresenceEntry(raw);
        if (entry) entries.set(entry.name, entry);
      }
      return entries;
    },
  };
};
