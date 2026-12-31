import { Account, Channel, Client, Push, Realtime, type Models } from "appwrite";
import { parsePush } from "../../lib/envelope";
import type { PresenceEntry, RawPresence } from "../../lib/presence";
import { Unauthorized, type Auth, type Backend, type Hub, type LiveHandlers } from "./backend";

// Must match OWNER_LABEL in lib/agents.ts (that module is server-only).
const OWNER_LABEL = "mimeowner";
// Appwrite JWTs last 15 minutes; make a new one well before that.
const JWT_REUSE_MS = 10 * 60 * 1000;
const ACCESS_REFRESH_MS = 45 * 60 * 1000;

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
    const { jwt } = await (await account()).createJWT();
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
function live(token: Token, on: LiveHandlers) {
  let stopped = false;
  let realtime: Realtime | null = null;
  let push: Push | null = null;
  let refresh: ReturnType<typeof setInterval> | undefined;

  const onPush = (data: string) => {
    const message = parsePush(data);
    if (message) on.message(message);
  };

  (async () => {
    const access = await api<Access>(token, "/api/access");
    if (stopped) return;
    const client = new Client().setEndpoint(access.endpoint).setProject(access.projectId).setJWT(access.jwt);
    if (access.pushEndpoint) client.setPushEndpoint(access.pushEndpoint);

    realtime = new Realtime(client);
    await realtime.subscribe(Channel.presences(), (event) => {
      const entry = toEntry(event.payload as RawPresence);
      if (entry) on.presence(entry, !event.events.some((name) => name.endsWith(".delete")));
    });

    // QoS 0: history already comes from the hub, so there is no need to replay what was missed.
    push = new Push(client);
    let subscription = await push.subscribe((incoming) => onPush(incoming.data), { retry: false });

    // The JWT lasts an hour. Realtime picks up the new one when it reconnects; Push only reads the
    // credential when subscribing, so subscribe again with it.
    refresh = setInterval(async () => {
      try {
        client.setJWT((await api<Access>(token, "/api/access")).jwt);
        subscription.unsubscribe();
        subscription = await push!.subscribe((incoming) => onPush(incoming.data), { retry: false });
      } catch {
        // Try again at the next refresh.
      }
    }, ACCESS_REFRESH_MS);
  })().catch(on.failed);

  return () => {
    stopped = true;
    clearInterval(refresh);
    push?.close();
    void realtime?.disconnect();
  };
}
