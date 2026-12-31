import { useCallback, useEffect, useState } from "react";
import type { Envelope } from "../../lib/envelope";
import type { AgentStatus } from "../../lib/hub-client";
import type { PresenceEntry } from "../../lib/presence";
import { Unauthorized, type Hub } from "./backend";
import { withPresence } from "./model";

// Whether the agent list could be read: on the first load, and each time it is read again.
export type HubStatus = "loading" | "ready" | "failed";

export type PresenceEvent = { id: string; who: string; online: boolean; ts: string };

// The bus as the page shows it: the agent list and history once, then live updates on top.
export function useHub(hub: Hub, onUnauthorized: () => void) {
  const [agents, setAgents] = useState<AgentStatus[]>([]);
  const [messages, setMessages] = useState<Envelope[]>([]);
  const [presence, setPresence] = useState<PresenceEvent[]>([]);
  const [status, setStatus] = useState<HubStatus>("loading");
  const [messagesStatus, setMessagesStatus] = useState<HubStatus>("loading");
  const failed = useCallback(
    (error: unknown) => {
      if (error instanceof Unauthorized) onUnauthorized();
    },
    [onUnauthorized],
  );

  const loadAgents = useCallback(() => {
    hub
      .agents()
      .then((list) => {
        setAgents(list);
        setStatus("ready");
      })
      .catch((error) => {
        setStatus("failed");
        failed(error);
      });
  }, [failed, hub]);

  useEffect(() => {
    loadAgents();
    hub
      .messages()
      .then((list) => {
        setMessages(list);
        setMessagesStatus("ready");
      })
      .catch((error) => {
        setMessagesStatus("failed");
        failed(error);
      });
  }, [loadAgents, failed, hub]);

  useEffect(() => {
    const onPresence = (entry: PresenceEntry, online: boolean) => {
      setAgents((previous) => {
        if (!previous.some((agent) => agent.name === entry.name)) {
          loadAgents();
          return previous;
        }
        return previous.map((agent) => (agent.name === entry.name ? withPresence(agent, entry, online) : agent));
      });
      setPresence((previous) =>
        previous[0]?.who === entry.name && previous[0]?.online === online
          ? previous
          : [{ id: crypto.randomUUID(), who: entry.name, online, ts: new Date().toISOString() }, ...previous].slice(0, 20),
      );
    };

    const onMessage = (message: Envelope) =>
      setMessages((previous) => (previous.some((m) => m.id === message.id) ? previous : [...previous, message]));

    return hub.live({ presence: onPresence, message: onMessage, failed });
  }, [loadAgents, failed, hub]);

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

  return { status, messagesStatus, agents, messages, presence, send: hub.send, remove, setupCommand };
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
