import type { BusClient, Connection, Log } from "../core/bus";
import type { Envelope } from "../core/envelope";
import type { Grant } from "../core/grant";
import type { ConnectInput, ConnectResponse } from "../core/hub";
import type { PresenceClient, PresenceMeta } from "../core/presence";

// This process's place on the bus: signs in with the hub, then connects for messages and shows that the
// agent is here. One name at a time.

export type SessionOptions = {
  hub: {
    // The name this process has, which the hub client sends along.
    agent: string | null;
    connect(input: ConnectInput): Promise<ConnectResponse>;
    renewPresence(grant: Grant): Promise<Grant>;
  };
  bus: BusClient;
  presence: PresenceClient;
  // What this agent says about itself. Asked each time it joins.
  describe: () => PresenceMeta;
  onMessage: (message: Envelope) => void;
  onJoined: (name: string) => void;
  log: Log;
};

export function createSession({ hub, bus, presence, describe, onMessage, onJoined, log }: SessionOptions) {
  let member: { name: string; connections: Connection[] } | null = null;
  let joining: Promise<string> | null = null;

  const closeAll = async (connections: Connection[]) => {
    for (const connection of connections) await connection.close();
  };

  async function leave() {
    const connections = member?.connections ?? [];
    member = null;
    await closeAll(connections);
  }

  async function join(wanted: string) {
    await leave();
    const meta = describe();
    const { name, ...grants } = await hub.connect({ name: wanted, pid: meta.pid, epic: meta.epic ?? null, role: meta.role ?? null });
    hub.agent = name;
    const connections: Connection[] = [];
    try {
      // Messages first, so whoever sees the agent here can already reach it.
      const message = (message: Envelope) => {
        // Its own messages to everyone come back.
        if (message.from !== name) onMessage(message);
      };
      connections.push(await bus.connect(grants.bus, { message, log }));
      connections.push(await presence.announce(grants.presence, { name, status: "online", meta }, { renew: (grant) => hub.renewPresence(grant), log }));
    } catch (error) {
      await closeAll(connections);
      throw error;
    }
    member = { name, connections };
    onJoined(name);
    log(`on the bus as "${name}"`);
    return name;
  }

  return {
    // The name it has now, or null while it isn't on the bus.
    get name() {
      return member?.name ?? null;
    },
    // Joins as `wanted` unless it already has that name; `again` signs in anew. Concurrent callers share
    // one sign-in. Answers the name it got, which may have a suffix.
    ensure(wanted: string, again = false): Promise<string> {
      if (member?.name === wanted && !joining && !again) return Promise.resolve(member.name);
      joining ??= join(wanted).finally(() => {
        joining = null;
      });
      return joining;
    },
    leave,
  };
}
