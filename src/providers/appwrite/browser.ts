import { Account, AppwriteException, Channel, Client, Push, Realtime, type Models } from "appwrite";
import type { BusWatcher } from "../../core/bus";
import { dataOf, type Grant } from "../../core/grant";
import { Unauthorized, type OwnerSignIn } from "../../core/owners";
import type { PresenceWatcher } from "../../core/presence";
import { APPWRITE, type SignInData, type WatchData } from "./grants";
import { parsePush } from "./payload";
import { OWNER_LABEL, toPresenceEntry, type RawPresence } from "./records";

// The sides that run in the dashboard.

// Appwrite JWTs last 15 minutes; make a new one well before that.
const JWT_REUSE_MS = 10 * 60 * 1000;

// You sign in as a user of your own Appwrite project, and the hub lets in users with the owner label, which
// `mime owner add <email>` gives.
export function appwriteSignIn(where: () => Promise<Grant>): OwnerSignIn {
  let account: Account | null = null;
  let cached: { jwt: string; at: number } | null = null;

  // Every action asks the hub where to sign in until it has an answer, so a failed request (say, the
  // function starting cold) doesn't leave the page stuck.
  const appwrite = async () => {
    if (!account) {
      const { endpoint, projectId } = dataOf<SignInData>(await where(), APPWRITE);
      account = new Account(new Client().setEndpoint(endpoint).setProject(projectId));
    }
    return account;
  };

  return {
    auth: {
      current: async () => {
        const user: Models.User | null = await (await appwrite()).get().catch(() => null);
        cached = null;
        return user && { email: user.email, owner: user.labels.includes(OWNER_LABEL) };
      },
      signIn: async (email, password) => {
        await (await appwrite()).createEmailPasswordSession({ email, password });
      },
      signOut: async () => {
        await (await appwrite()).deleteSession({ sessionId: "current" }).catch(() => {});
      },
    },
    token: async () => {
      if (cached && Date.now() - cached.at < JWT_REUSE_MS) return cached.jwt;
      const { jwt } = await (await appwrite()).createJWT().catch((error) => {
        // The session ended, so trying again can't help.
        if (error instanceof AppwriteException && error.code === 401) throw new Unauthorized(error.message);
        throw error;
      });
      cached = { jwt, at: Date.now() };
      return jwt;
    },
  };
}

function clientFor(grant: Grant) {
  const { endpoint, projectId, pushEndpoint, jwt } = dataOf<WatchData>(grant, APPWRITE);
  const client = new Client().setEndpoint(endpoint).setProject(projectId).setJWT(jwt);
  if (pushEndpoint) client.setPushEndpoint(pushEndpoint);
  return client;
}

// Realtime and Push would each reconnect by themselves, but on their own schedule and, for Push, with the
// access it started with, which lasts an hour. So both report every break instead:
// - Realtime: onClose for every closed socket, onError for socket errors and errors the server sends. It
//   ignores missing answers to its pings, so it can't tell that the network silently went away.
// - Push: onClose and onError too, also when the broker misses a ping (every 60 seconds).

export const appwritePresenceWatcher: PresenceWatcher = {
  watch(grant, on) {
    const realtime = new Realtime(clientFor(grant));
    realtime.onClose(() => on.lost(new Error("Realtime closed")));
    realtime.onError((error) => on.lost(error));
    const ready = realtime.subscribe(Channel.presences(), (event) => {
      const entry = toPresenceEntry(event.payload as RawPresence);
      if (entry) on.presence(entry, !event.events.some((name) => name.endsWith(".delete")));
    });
    return { ready: ready.then(() => {}), close: () => void realtime.disconnect().catch(() => {}) };
  },
};

export const appwriteBusWatcher: BusWatcher = {
  watch(grant, on) {
    const push = new Push(clientFor(grant)).onClose(() => on.lost(new Error("Push closed"))).onError(on.lost);
    // QoS 0: after reconnecting the page reads the history again, so nothing needs replaying.
    const ready = push.subscribe(
      (incoming) => {
        const message = parsePush(incoming.data);
        if (message) on.message(message);
      },
      { retry: false },
    );
    return { ready: ready.then(() => {}), close: () => push.close() };
  },
};
