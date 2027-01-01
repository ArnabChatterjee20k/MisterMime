import type { BusClient } from "../../core/bus";
import { dataOf } from "../../core/grant";
import type { PresenceClient } from "../../core/presence";
import { APPWRITE, type PushData, type RealtimeData } from "./grants";
import { parsePush } from "./payload";
import { JWT_REFRESH_MS, userIdFor } from "./records";

// The sides that run in an agent's MCP process. The SDK prefers a JWT over a session whenever both are set,
// so Push and Realtime each get their own client (see grants.ts).

// The web SDK carries Push (MQTT) and Realtime. It must load after the runtime shim.
export async function loadWebSdk() {
  await import("./shim");
  return import("appwrite");
}

const reason = (error: unknown) => (error instanceof Error ? error.message : error);

export const appwriteBusClient: BusClient = {
  async connect(grant, { message, log }) {
    const { endpoint, projectId, pushEndpoint, secret, pushClientId } = dataOf<PushData>(grant, APPWRITE);
    const sdk = await loadWebSdk();
    const client = new sdk.Client().setEndpoint(endpoint).setProject(projectId).setSession(secret).setPushClientId(pushClientId);
    if (pushEndpoint) client.setPushEndpoint(pushEndpoint);
    const push = new sdk.Push(client)
      .onOpen(() => log("push connected"))
      .onClose(() => log("push disconnected"))
      .onError((error) => log("push error:", error.message));
    await push.subscribe(
      (incoming) => {
        const received = parsePush(incoming.data);
        if (received) message(received);
        else log("ignored a push without a MisterMime envelope");
      },
      { retry: true },
    );
    return { close: async () => push.close() };
  },
};

export const appwritePresenceClient: PresenceClient = {
  async announce(grant, { name, status, meta }, { renew, log }) {
    const { endpoint, projectId, jwt } = dataOf<RealtimeData>(grant, APPWRITE);
    const sdk = await loadWebSdk();
    const client = new sdk.Client().setEndpoint(endpoint).setProject(projectId).setJWT(jwt);
    const realtime = new sdk.Realtime(client);
    let current = grant;
    const refresh = setInterval(async () => {
      try {
        current = await renew(current);
        client.setJWT(dataOf<RealtimeData>(current, APPWRITE).jwt);
      } catch (error) {
        log("could not refresh the Realtime JWT:", reason(error));
      }
    }, JWT_REFRESH_MS);
    const close = async () => {
      clearInterval(refresh);
      // Closing the socket is what removes this agent's presence.
      await realtime.disconnect().catch(() => {});
    };
    try {
      // The SDK sends this again after a brief reconnect.
      await realtime.upsertPresence({
        presenceId: userIdFor(name),
        status,
        metadata: meta,
        permissions: [sdk.Permission.read(sdk.Role.users())],
      });
    } catch (error) {
      await close();
      throw error;
    }
    return { close };
  },
};
