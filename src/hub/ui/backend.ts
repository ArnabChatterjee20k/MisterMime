import type { Envelope } from "../../core/envelope";
import type { AgentStatus, SendInput } from "../../core/hub";
import type { Auth } from "../../core/owners";
import type { PresenceEntry } from "../../core/presence";

// Everything the dashboard needs from outside the page. deployed.ts is the real one; the local dev mode
// (src/hub/dev) passes in a fake. Whoever renders <App> chooses, so production never refers to the fake.
export type Backend = { auth: Auth; hub: Hub };

// Requests reject with Unauthorized (core/owners.ts) when the hub no longer accepts this user.
export type Hub = {
  agents: () => Promise<AgentStatus[]>;
  messages: () => Promise<Envelope[]>;
  send: (input: SendInput) => Promise<Envelope>;
  remove: (name: string) => Promise<void>;
  // The bus key, for the setup command.
  key: () => Promise<string>;
  // Opens one live connection and returns how to close it. It never reconnects by itself: live.ts does.
  live: (on: LiveHandlers) => () => void;
};

export type LiveHandlers = {
  presence: (entry: PresenceEntry, online: boolean) => void;
  message: (message: Envelope) => void;
  // Live updates arrive from now on.
  open: () => void;
  // The connection broke or couldn't open, and is closed. Called at most once, and not after closing it.
  lost: (error: unknown) => void;
};
