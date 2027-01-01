import type { Envelope } from "./envelope";
import type { Grant } from "./grant";

// The message bus: how messages travel. Three sides, because they run in three places. A provider has to
// offer all of them.

export type Log = (...args: unknown[]) => void;

// Something open that can be closed. Closing twice does nothing.
export type Connection = { close(): Promise<void> };

// Who gets a message: these agents, or everyone on the bus.
export type Recipients = { agents: string[]; everyone?: boolean };

// In the hub. It keeps nothing between requests, so neither may this.
export interface BusServer {
  // Lets an agent that just signed in receive its messages. `account` is what AgentRecords.signIn gave.
  grant(name: string, account: Grant): Promise<Grant>;
  // Lets the dashboard receive every message that is sent to the hub's own name or to everyone.
  watchGrant(): Promise<Grant>;
  // Rejects when the bus didn't take the message. Agents that are offline get it when they return.
  deliver(message: Envelope, recipients: Recipients): Promise<void>;
  // The newest messages the bus carried, at most `limit`, oldest first.
  history(limit: number): Promise<Envelope[]>;
}

// In each agent's MCP process. It reconnects by itself and then gets what it missed.
export interface BusClient {
  connect(grant: Grant, on: { message: (message: Envelope) => void; log: Log }): Promise<Connection>;
}

export type Watch = {
  // Settles once updates arrive, or can't.
  ready: Promise<void>;
  // Works before `ready` too.
  close: () => void;
};

// In the dashboard. It doesn't reconnect: `lost` says that it broke.
export interface BusWatcher {
  watch(grant: Grant, on: { message: (message: Envelope) => void; lost: (error: unknown) => void }): Watch;
}
