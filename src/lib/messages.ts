import { randomUUID } from "node:crypto";
import { ID, Query } from "node-appwrite";
import type { AppwriteServer } from "./appwrite";
import { HUB_NAME, nameFor, userIdFor } from "./agents";
import { waiting } from "./needs";
import { listAll } from "./pages";
import { EVERYONE_TOPIC } from "./provision";
import { EVERYONE, findEnvelope, fromNotification, HUMAN, INTENTS, type Envelope, type Intent } from "./envelope";

export { EVERYONE, HUMAN, INTENTS, parsePush, type Envelope, type Intent } from "./envelope";

export function envelope(input: { from: string; to: string; body: string; intent?: Intent; thread?: string; epic?: string }): Envelope {
  return {
    id: randomUUID(),
    from: input.from,
    to: input.to,
    thread: input.thread || "direct",
    intent: input.intent && INTENTS.includes(input.intent) ? input.intent : "ask",
    body: input.body,
    ts: new Date().toISOString(),
    ...(input.epic ? { epic: input.epic } : {}),
  };
}

// Delivers through Appwrite Push to each recipient's own `users/<id>` topic, or to the everyone topic.
// The broker holds messages for offline recipients (QoS 1) and replays them when they reconnect.
export async function deliver(server: AppwriteServer, message: Envelope, recipients: { users: string[]; everyone?: boolean }) {
  await server.messaging.createPush({
    messageId: ID.unique(),
    topics: recipients.everyone ? [EVERYONE_TOPIC] : [],
    users: recipients.users.map(userIdFor),
    title: `${message.from} → ${message.to === EVERYONE ? "everyone" : message.to}`,
    body: message.body.slice(0, 180),
    data: { mime: JSON.stringify(message) },
  });
}

// How many of the newest messages the hub returns, and how far back it looks for requests that still wait
// for the human. Looking back takes one request to Appwrite per 100 messages, so at most 10.
export const RECENT = 50;
export const LOOK_BACK = 1000;

// The newest messages, and older ones that still wait for the human, oldest first.
export async function history(server: AppwriteServer): Promise<Envelope[]> {
  const stored = await listAll(
    async (queries) => (await server.messaging.listMessages({ queries })).messages,
    [Query.equal("providerType", ["push"]), Query.orderDesc("$createdAt")],
    LOOK_BACK,
  );
  const messages = stored
    .map((message) => {
      const recipient = nameFor(message.users[0] ?? "");
      const to = message.topics.includes(EVERYONE_TOPIC) ? EVERYONE : !recipient || recipient === HUB_NAME ? HUMAN : recipient;
      const sent = findEnvelope(message.data) ?? fromNotification({ messageId: message.$id, notification: message.data }, to);
      return sent && !findEnvelope(message.data) ? { ...sent, ts: message.$createdAt } : sent;
    })
    .filter((message): message is Envelope => message !== null)
    .reverse();
  const open = new Set(waiting(messages));
  return messages.filter((message, index) => index >= messages.length - RECENT || open.has(message));
}
