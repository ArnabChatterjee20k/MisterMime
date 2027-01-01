// The message every part of MisterMime passes around.
export const INTENTS = ["ask", "delegate", "report", "done", "needs_decision", "blocked"] as const;
export type Intent = (typeof INTENTS)[number];

export const EVERYONE = "*";
export const HUMAN = "you";

export type Envelope = {
  id: string;
  from: string;
  to: string;
  thread: string;
  intent: Intent;
  body: string;
  ts: string;
  // The epic the sender works on, when it was started by `mime epic`.
  epic?: string;
};

export function envelope(input: { from: string; to: string; body: string; intent?: Intent; thread?: string; epic?: string }): Envelope {
  return {
    id: crypto.randomUUID(),
    from: input.from,
    to: input.to,
    thread: input.thread || "direct",
    intent: input.intent && INTENTS.includes(input.intent) ? input.intent : "ask",
    body: input.body,
    ts: new Date().toISOString(),
    ...(input.epic ? { epic: input.epic } : {}),
  };
}
