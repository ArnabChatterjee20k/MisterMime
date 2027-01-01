import type { Envelope } from "./envelope";
import type { Launch } from "./terminal";

// The coding agent that MisterMime starts, talks to and listens to. Claude Code is the provider today;
// another one has to offer all of this.

// The hub's address and the key that lets a machine use it.
export type BusConfig = { hub: string; key: string };

export type SessionSpec = {
  // The tab it runs in, and its name on the bus.
  tab: string;
  agent: string;
  cwd: string;
  env: Record<string, string>;
  prompt?: string;
  model?: string;
  // A git worktree to create and work in.
  worktree?: string;
  sessionId?: string;
  // Continue the conversation `sessionId` names instead of starting one under it.
  resume?: boolean;
  // Shorten the conversation well before the model's own limit, for sessions that make many calls.
  compactEarly?: boolean;
};

export type Skill = "epic-coordinator" | "epic-worker";

// What one or more sessions used. `prs` are the pull requests they linked; `unpriced` the models whose
// calls are not in `cost`.
export type Usage = { calls: number; contextTokens: number; longCalls: number; reloads: number; cost: number; unpriced: Set<string>; prs: Set<string> };

// A message as the harness takes it over its MCP connection.
export type Notification = { method: string; params: Record<string, unknown> };

export interface Harness {
  // What people see, and what an agent's presence says.
  label: string;
  // The command a person runs to start a session on the bus.
  startCommand: string;

  // Throws, saying what to do, when it isn't installed here or is too old.
  check(): void;
  // Adds MisterMime's MCP server to every session on this machine, replacing an earlier entry.
  register(config: BusConfig, runtime: string, edge: string): void;
  // False when it wasn't registered.
  unregister(): boolean;
  // What `register` saved, or null.
  savedConfig(): BusConfig | null;

  // How to start a session that knows MisterMime's skills and can't delegate by itself.
  launch(spec: SessionSpec): Launch;
  // The start of a prompt that loads a skill.
  skillPrompt(skill: Skill): string;
  canResume(sessionId: string): boolean;
  // Null when nothing about these sessions is found on this machine.
  usage(sessionIds: string[]): Usage | null;

  // The session that started this MCP process. `oneShot`: it answers one prompt and ends, so it never
  // joins the bus. `listens`: it shows messages sent with `notification`.
  parentSession(): { oneShot: boolean; listens: boolean };
  // For sessions that listen: the MCP capabilities to declare, how messages look, and one message.
  channel: {
    capabilities: Record<string, object>;
    arrival: string;
    notification(message: Envelope): Notification;
  };
  // For sessions that get messages typed in: whether the screen shows a question, which Enter would answer.
  isAsking(screen: string): boolean;
}
