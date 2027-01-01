import type { OldHub, OldMachines } from "../../core/hub";
import { APPWRITE, type PushData, type RealtimeData, type WatchData } from "./grants";
import { userIdFor } from "./records";

// See OldMachines and OldHub in src/core/hub.ts. Delete this file with them.

// What /api/connect answered before grants.
type FlatConnect = { name: string } & PushData & RealtimeData & { userId: string };

export const appwriteOldMachines: OldMachines = {
  connect: ({ name, bus, presence }) => ({ ...(presence.data as RealtimeData), ...(bus.data as PushData), name, userId: userIdFor(name) }),
  access: ({ bus }) => ({ ...(bus.data as WatchData) }),
  renewal: ({ sessionId }) =>
    typeof sessionId === "string" && sessionId ? { provider: APPWRITE, data: { endpoint: "", projectId: "", sessionId, jwt: "" } satisfies RealtimeData } : null,
  renewed: ({ data }) => ({ jwt: (data as RealtimeData).jwt }),
};

export const appwriteOldHub: OldHub = {
  connected(body) {
    const { name, endpoint, projectId, pushEndpoint, secret, pushClientId, sessionId, jwt } = body as FlatConnect;
    return {
      name,
      bus: { provider: APPWRITE, data: { endpoint, projectId, pushEndpoint, secret, pushClientId } satisfies PushData },
      presence: { provider: APPWRITE, data: { endpoint, projectId, sessionId, jwt } satisfies RealtimeData },
    };
  },
  renewal: ({ data }) => ({ sessionId: (data as RealtimeData).sessionId }),
  renewed: (body, grant) => ({ provider: APPWRITE, data: { ...(grant.data as RealtimeData), jwt: String(body.jwt) } }),
};
