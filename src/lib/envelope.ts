// The message envelope and its parsing. No Node or server dependencies, so the hub page can use it too.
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

// Push payloads and stored Messaging records nest `data` differently; look for the envelope a
// couple of levels deep instead of assuming one shape.
export function findEnvelope(value: unknown, depth = 0): Envelope | null {
  if (!value || typeof value !== "object" || depth > 3) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.mime === "string") {
    try {
      const parsed = JSON.parse(record.mime);
      if (parsed && typeof parsed.body === "string" && typeof parsed.from === "string") return parsed;
    } catch {
      return null;
    }
  }
  for (const child of Object.values(record)) {
    const found = findEnvelope(child, depth + 1);
    if (found) return found;
  }
  return null;
}

// A push sent straight from Appwrite (the Console, or any server SDK) has a title and body but no
// envelope. It counts as a message from the human.
export function fromNotification(value: unknown, to: string): Envelope | null {
  const record = value as { messageId?: string; notification?: { title?: string; body?: string } } | null;
  const body = record?.notification?.body?.trim();
  if (!record?.messageId || !body) return null;
  return { id: record.messageId, from: HUMAN, to, thread: "direct", intent: "ask", body, ts: new Date().toISOString() };
}

export function parsePush(raw: string, to = EVERYONE): Envelope | null {
  try {
    const payload = JSON.parse(raw);
    return findEnvelope(payload) ?? fromNotification(payload, to);
  } catch {
    return null;
  }
}

