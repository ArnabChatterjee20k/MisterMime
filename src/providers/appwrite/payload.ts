import { EVERYONE, HUMAN, type Envelope } from "../../core/envelope";

// Finds the message in what Appwrite Push delivers and Appwrite Messaging stores. Browser-safe.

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
