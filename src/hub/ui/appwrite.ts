import { Account, AppwriteException, Channel, Client, Push, Realtime, type Models } from "appwrite";
import { parsePush } from "../../lib/envelope";
import type { PresenceEntry, RawPresence } from "../../lib/presence";
import { Unauthorized, type Auth, type Backend, type Hub, type LiveHandlers } from "./backend";

// Must match OWNER_LABEL in lib/agents.ts (that module is server-only).
const OWNER_LABEL = "mimeowner";
// Appwrite JWTs last 15 minutes; make a new one well before that.
const JWT_REUSE_MS = 10 * 60 * 1000;

type Token = () => Promise<string>;
type Access = { endpoint: string; projectId: string; pushEndpoint?: string; jwt: string };

// The real backend: you sign in as a user of your own Appwrite project, and the hub lets in users with
// the owner label, which `mime owner add <email>` gives.
export function appwriteBackend(): Backend {
  const { auth, token } = appwriteAuth();
  return { auth, hub: appwriteHub(token) };
}

function appwriteAuth(): { auth: Auth; token: Token } {
  let pending: Promise<Account> | null = null;
  let cached: { jwt: string; at: number } | null = null;

  // Where to sign in comes from the hub. Every action waits for it, and a failed fetch (say, the
  // function starting cold) is tried again by the next action instead of leaving the page stuck.
  const account = () => {
    pending ??= fetch("/api/config")
      .then((response) => {
        if (!response.ok) throw new Error(`The hub answered ${response.status}`);
        return response.json() as Promise<{ endpoint: string; projectId: string }>;
      })
      .then(({ endpoint, projectId }) => new Account(new Client().setEndpoint(endpoint).setProject(projectId)))
      .catch((error) => {
        pending = null;
        throw error;
      });
    return pending;
  };

  const auth: Auth = {
    current: async () => {
      const user: Models.User | null = await (await account()).get().catch(() => null);
      cached = null;
      return user && { email: user.email, owner: user.labels.includes(OWNER_LABEL) };
    },
    signIn: async (email, password) => {
      await (await account()).createEmailPasswordSession({ email, password });
    },
    signOut: async () => {
      await (await account()).deleteSession({ sessionId: "current" }).catch(() => {});
    },
  };

  // What the page sends the hub to prove who it is.
  const token = async () => {
    if (cached && Date.now() - cached.at < JWT_REUSE_MS) return cached.jwt;
    const { jwt } = await (await account()).createJWT().catch((error) => {
      // The session ended, so trying again can't help.
      if (error instanceof AppwriteException && error.code === 401) throw new Unauthorized(error.message);
      throw error;
    });
    cached = { jwt, at: Date.now() };
    return jwt;
  };

  return { auth, token };
}

async function api<T>(token: Token, path: string, init: RequestInit = {}): Promise<T> {
  const headers = { "content-type": "application/json", authorization: `Bearer ${await token()}` };
  const response = await fetch(path, { ...init, headers });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) throw new Unauthorized((payload as { error?: string }).error);
  if (!response.ok) throw new Error((payload as { error?: string }).error ?? response.statusText);
  return payload as T;
}

function appwriteHub(token: Token): Hub {
  return {
    agents: () => api(token, "/api/agents"),
    messages: () => api(token, "/api/messages"),
    send: (input) => api(token, "/api/send", { method: "POST", body: JSON.stringify(input) }),
    remove: async (name) => {
      await api(token, `/api/agents/${encodeURIComponent(name)}`, { method: "DELETE" });
    },
    key: async () => (await api<{ key: string }>(token, "/api/setup")).key,
    live: (on) => live(token, on),
  };
}

// Agents are Appwrite users named `mm-<agent>`.
const agentName = (userId: string) => (userId.startsWith("mm-") ? userId.slice(3) : null);

function toEntry(raw: RawPresence): PresenceEntry | null {
  const name = agentName(raw.userId);
  if (!name) return null;
  return { name, status: raw.status ?? "online", meta: (raw.metadata ?? {}) as PresenceEntry["meta"], updatedAt: raw.$updatedAt };
}

// The hub only answers requests. Everything live comes straight from Appwrite, as the hub's user:
// presence over Realtime, and new messages over Push (the hub's user gets a copy of every message).
//
// The two count as one connection: when either breaks, both close. Each would reconnect by itself, but on
// its own schedule and, for Push, with the access it started with, which lasts an hour. What they report:
// - Realtime: onClose for every closed socket, onError for socket errors and errors the server sends. It
//   ignores missing answers to its pings, so it can't tell that the network silently went away.
// - Push: onClose and onError too, also when the broker misses a ping (every 60 seconds).
function live(token: Token, on: LiveHandlers) {
  let closed = false;
  let realtime: Realtime | null = null;
  let push: Push | null = null;

  const close = () => {
    closed = true;
    push?.close();
    realtime?.disconnect().catch(() => {});
  };
  const lost = (error: unknown) => {
    if (closed) return;
    close();
    on.lost(error);
  };

  (async () => {
    const access = await api<Access>(token, "/api/access");
    if (closed) return;
    const client = new Client().setEndpoint(access.endpoint).setProject(access.projectId).setJWT(access.jwt);
    if (access.pushEndpoint) client.setPushEndpoint(access.pushEndpoint);

    realtime = new Realtime(client);
    realtime.onClose(() => lost(new Error("Realtime closed")));
    realtime.onError((error) => lost(error));
    await realtime.subscribe(Channel.presences(), (event) => {
      const entry = toEntry(event.payload as RawPresence);
      if (entry) on.presence(entry, !event.events.some((name) => name.endsWith(".delete")));
    });
    if (closed) return;

    push = new Push(client).onClose(() => lost(new Error("Push closed"))).onError(lost);
    // QoS 0: after reconnecting the page reads the history again, so nothing needs replaying.
    await push.subscribe(
      (incoming) => {
        const message = parsePush(incoming.data);
        if (message) on.message(message);
      },
      { retry: false },
    );
    if (!closed) on.open();
  })().catch(lost);

  return close;
}
