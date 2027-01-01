import { useCallback, useEffect, useRef, useState } from "react";
import type { Envelope } from "../../core/envelope";
import type { AgentStatus, SendInput } from "../../core/hub";
import type { PresenceEntry } from "../../core/presence";
import { Unauthorized } from "../../core/owners";
import type { Hub } from "./backend";
import { keepLive, type Link } from "./live";
import { withPresence } from "./model";

// Whether something was read from the hub: "ready" once it was, even if reading it again fails later.
export type HubStatus = "loading" | "ready" | "failed";

export type PresenceEvent = { id: string; who: string; online: boolean; ts: string };

// What was read plus what arrived live or was sent meanwhile, each message once, oldest first.
export function mergeMessages(known: Envelope[], read: Envelope[]) {
  const ids = new Set(read.map((message) => message.id));
  const others = known.filter((message) => !ids.has(message.id));
  return others.length ? [...read, ...others].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)) : read;
}

// The bus as the page shows it: the agent list and history, then live updates on top. live.ts decides
// when to read them again.
export function useHub(hub: Hub, onUnauthorized: () => void) {
  const [agents, setAgents] = useState<AgentStatus[]>([]);
  const [messages, setMessages] = useState<Envelope[]>([]);
  const [presence, setPresence] = useState<PresenceEvent[]>([]);
  const [status, setStatus] = useState<{ agents: HubStatus; messages: HubStatus }>({ agents: "loading", messages: "loading" });
  const [link, setLink] = useState<Link>({ trouble: false, trying: true });
  const refresh = useRef(() => {});

  const addMessage = useCallback(
    (message: Envelope) => setMessages((previous) => (previous.some((m) => m.id === message.id) ? previous : [...previous, message])),
    [],
  );

  useEffect(() => {
    const known = new Set<string>();

    const read = async <T>(what: "agents" | "messages", request: () => Promise<T>, use: (answer: T) => void) => {
      try {
        use(await request());
        setStatus((previous) => ({ ...previous, [what]: "ready" }));
      } catch (error) {
        setStatus((previous) => (previous[what] === "ready" ? previous : { ...previous, [what]: "failed" }));
        throw error;
      }
    };
    const load = async () => {
      const results = await Promise.allSettled([
        read("agents", hub.agents, (list) => {
          for (const agent of list) known.add(agent.name);
          setAgents(list);
        }),
        read("messages", hub.messages, (list) => setMessages((previous) => mergeMessages(previous, list))),
      ]);
      const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
      if (errors.length) throw errors.find((error) => error instanceof Unauthorized) ?? errors[0];
    };

    const onPresence = (entry: PresenceEntry, online: boolean) => {
      // Someone new: the hub knows the rest about them.
      if (!known.has(entry.name)) refresh.current();
      setAgents((previous) => previous.map((agent) => (agent.name === entry.name ? withPresence(agent, entry, online) : agent)));
      setPresence((previous) =>
        previous[0]?.who === entry.name && previous[0]?.online === online
          ? previous
          : [{ id: crypto.randomUUID(), who: entry.name, online, ts: new Date().toISOString() }, ...previous].slice(0, 20),
      );
    };

    const kept = keepLive({ live: hub.live, on: { presence: onPresence, message: addMessage }, load, report: setLink, onUnauthorized });
    refresh.current = kept.refresh;
    return kept.stop;
  }, [addMessage, hub, onUnauthorized]);

  // Shown right away: the live copy may never come, and is dropped if it does.
  const send = useCallback(
    async (input: SendInput) => {
      const message = await hub.send(input);
      addMessage(message);
      return message;
    },
    [addMessage, hub],
  );

  const retry = useCallback(() => refresh.current(), []);

  // Puts another machine on the bus, run from its copy of the repo. It installs Bun and Claude Code if
  // they're missing. It carries the bus key, so only owners get it.
  const setupCommand = useCallback(
    async (os: "unix" | "windows") => {
      const key = await hub.key();
      return os === "windows" ? `.\\install.bat ${location.origin} ${key}` : `./install.sh ${location.origin} ${key}`;
    },
    [hub],
  );

  const remove = useCallback(
    async (name: string) => {
      await hub.remove(name);
      setAgents((previous) => previous.filter((agent) => agent.name !== name));
    },
    [hub],
  );

  return { status, link, retry, agents, messages, presence, send, remove, setupCommand };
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
