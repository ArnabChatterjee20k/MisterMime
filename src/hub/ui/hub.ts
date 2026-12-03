import { Channel, Client, Push, Realtime } from "appwrite";
import { useCallback, useEffect, useState } from "react";
import { parsePush, type Envelope } from "../../lib/envelope";
import type { AgentStatus, SendInput } from "../../lib/hub-client";
import type { PresenceEntry, RawPresence } from "../../lib/presence";

export class Unauthorized extends Error {}

export type Token = () => Promise<string>;

async function api<T>(token: Token, path: string, init: RequestInit = {}): Promise<T> {
  const headers = { "content-type": "application/json", authorization: `Bearer ${await token()}` };
  const response = await fetch(path, { ...init, headers });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) throw new Unauthorized((payload as { error?: string }).error);
  if (!response.ok) throw new Error((payload as { error?: string }).error ?? response.statusText);
  return payload as T;
}

export type PresenceEvent = { id: string; who: string; online: boolean; ts: string };

type Access = { endpoint: string; projectId: string; pushEndpoint?: string; jwt: string };

const JWT_REFRESH_MS = 45 * 60 * 1000;

// Agents are Appwrite users with ids `mm-<home>`. Their presence carries their current name.
function toEntry(raw: RawPresence): PresenceEntry | null {
  if (!raw.userId.startsWith("mm-")) return null;
  const name = typeof raw.metadata?.name === "string" ? raw.metadata.name : raw.userId.slice(3);
  return { id: raw.userId, name, status: raw.status ?? "online", meta: (raw.metadata ?? {}) as PresenceEntry["meta"], updatedAt: raw.$updatedAt };
}

// The hub only answers requests: the agent list and message history. Everything live comes straight
// from Appwrite, as the hub's user: presence over Realtime, and new messages over Push (the hub's user
// gets a copy of every message).
export function useHub(token: Token, onUnauthorized: () => void) {
  const [agents, setAgents] = useState<AgentStatus[]>([]);
  const [messages, setMessages] = useState<Envelope[]>([]);
  const [presence, setPresence] = useState<PresenceEvent[]>([]);
  const failed = useCallback(
    (error: unknown) => {
      if (error instanceof Unauthorized) onUnauthorized();
    },
    [onUnauthorized],
  );

  const loadAgents = useCallback(() => {
    api<AgentStatus[]>(token, "/api/agents").then(setAgents).catch(failed);
  }, [failed, token]);

  useEffect(() => {
    loadAgents();
    api<Envelope[]>(token, "/api/messages").then(setMessages).catch(failed);
  }, [loadAgents, failed, token]);

  useEffect(() => {
    let stopped = false;
    let realtime: Realtime | null = null;
    let push: Push | null = null;
    let refresh: ReturnType<typeof setInterval> | undefined;

    const onPresence = (raw: RawPresence, online: boolean) => {
      const entry = toEntry(raw);
      if (!entry) return;
      setAgents((previous) => {
        if (!previous.some((agent) => agent.id === entry.id)) {
          loadAgents();
          return previous;
        }
        // A presence update also carries a rename.
        return previous.map((agent) =>
          agent.id === entry.id ? { ...agent, name: online ? entry.name : agent.name, online, presence: online ? entry : null } : agent,
        );
      });
      setPresence((previous) =>
        previous[0]?.who === entry.name && previous[0]?.online === online
          ? previous
          : [{ id: crypto.randomUUID(), who: entry.name, online, ts: new Date().toISOString() }, ...previous].slice(0, 20),
      );
    };

    const onMessage = (data: string) => {
      const message = parsePush(data);
      if (!message) return;
      setMessages((previous) => (previous.some((m) => m.id === message.id) ? previous : [...previous, message]));
    };

    (async () => {
      const access = await api<Access>(token, "/api/access");
      if (stopped) return;
      const client = new Client().setEndpoint(access.endpoint).setProject(access.projectId).setJWT(access.jwt);
      if (access.pushEndpoint) client.setPushEndpoint(access.pushEndpoint);

      realtime = new Realtime(client);
      await realtime.subscribe(Channel.presences(), (event) =>
        onPresence(event.payload as RawPresence, !event.events.some((name) => name.endsWith(".delete"))),
      );

      // QoS 0: history already comes from the hub, so there is no need to replay what was missed.
      push = new Push(client);
      let subscription = await push.subscribe((incoming) => onMessage(incoming.data), { retry: false });

      // The JWT lasts an hour. Realtime picks up the new one when it reconnects; Push only reads the
      // credential when subscribing, so subscribe again with it.
      refresh = setInterval(async () => {
        try {
          client.setJWT((await api<Access>(token, "/api/access")).jwt);
          subscription.unsubscribe();
          subscription = await push!.subscribe((incoming) => onMessage(incoming.data), { retry: false });
        } catch {
          // Try again at the next refresh.
        }
      }, JWT_REFRESH_MS);
    })().catch(failed);

    return () => {
      stopped = true;
      clearInterval(refresh);
      push?.close();
      void realtime?.disconnect();
    };
  }, [loadAgents, failed, token]);

  const send = useCallback(
    (input: SendInput) => api<Envelope>(token, "/api/send", { method: "POST", body: JSON.stringify(input) }),
    [token],
  );

  // Puts another machine on the bus, run from its copy of the repo. It installs Bun and Claude Code if
  // they're missing. It carries the bus key, so only owners get it.
  const setupCommand = useCallback(
    async (os: "unix" | "windows") => {
      const { key } = await api<{ key: string }>(token, "/api/setup");
      return os === "windows" ? `.\\install.bat ${location.origin} ${key}` : `./install.sh ${location.origin} ${key}`;
    },
    [token],
  );

  const remove = useCallback(
    async (name: string) => {
      await api(token, `/api/agents/${encodeURIComponent(name)}`, { method: "DELETE" });
      setAgents((previous) => previous.filter((agent) => agent.name !== name));
    },
    [token],
  );

  return { agents, messages, presence, send, remove, setupCommand };
}

// Small per-browser preferences: motion on/off and when each conversation was last read.
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const store = useCallback(
    (next: T | ((previous: T) => T)) => {
      setValue((previous) => {
        const resolved = next instanceof Function ? next(previous) : next;
        try {
          localStorage.setItem(key, JSON.stringify(resolved));
        } catch {
          // Storage can be unavailable (private mode); the preference just won't persist.
        }
        return resolved;
      });
    },
    [key],
  );
  return [value, store] as const;
}
