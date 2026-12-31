import type { Envelope } from "../../lib/envelope";
import type { AgentStatus, SendInput } from "../../lib/hub-client";
import type { PresenceEntry } from "../../lib/presence";

// Everything the dashboard needs from outside the page. appwrite.ts is the real one; the local dev mode
// (src/hub/dev) passes in a fake. Whoever renders <App> chooses, so production never refers to the fake.
export type Backend = { auth: Auth; hub: Hub };

export type Account = { email: string; owner: boolean };

export type Auth = {
  // Who is signed in, or null. Rejects when the hub can't be reached.
  current: () => Promise<Account | null>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

// Requests reject with Unauthorized when the hub no longer accepts this user.
export class Unauthorized extends Error {}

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
