import { randomUUID } from "node:crypto";
import { ID, Query } from "node-appwrite";
import type { AppwriteServer } from "./appwrite";
import { HUB_NAME, listAgents, userIdFor } from "./agents";
import { EVERYONE_TOPIC } from "./provision";
import { EVERYONE, findEnvelope, fromNotification, HUMAN, INTENTS, type Envelope, type Intent } from "./envelope";

export { EVERYONE, HUMAN, INTENTS, parsePush, type Envelope, type Intent } from "./envelope";

export function envelope(input: { from: string; to: string; body: string; intent?: Intent; thread?: string }): Envelope {
  return {
    id: randomUUID(),
    from: input.from,
    to: input.to,
    thread: input.thread || "direct",
    intent: input.intent && INTENTS.includes(input.intent) ? input.intent : "ask",
    body: input.body,
    ts: new Date().toISOString(),
  };
}

// Delivers through Appwrite Push to each recipient's own `users/<id>` topic (`users` are user ids), or
// to the everyone topic.
// The broker holds messages for offline recipients (QoS 1) and replays them when they reconnect.
export async function deliver(server: AppwriteServer, message: Envelope, recipients: { users: string[]; everyone?: boolean }) {
  await server.messaging.createPush({
    messageId: ID.unique(),
    topics: recipients.everyone ? [EVERYONE_TOPIC] : [],
    users: recipients.users,
    title: `${message.from} → ${message.to === EVERYONE ? "everyone" : message.to}`,
    body: message.body.slice(0, 180),
    data: { mime: JSON.stringify(message) },
  });
}

export async function history(server: AppwriteServer, limit = 50): Promise<Envelope[]> {
  const [{ messages }, agents] = await Promise.all([
    server.messaging.listMessages({
      queries: [Query.equal("providerType", ["push"]), Query.orderDesc("$createdAt"), Query.limit(limit)],
    }),
    listAgents(server),
  ]);
  const names = new Map(agents.map((agent) => [agent.id, agent.name]));
  const hubId = userIdFor(HUB_NAME);
  return messages
    .map((message) => {
      // Only pushes sent outside the hub need this: the hub's own carry their envelope.
      const recipient = message.users.find((id) => id !== hubId);
      const to = message.topics.includes(EVERYONE_TOPIC) ? EVERYONE : recipient ? (names.get(recipient) ?? recipient) : HUMAN;
      const sent = findEnvelope(message.data) ?? fromNotification({ messageId: message.$id, notification: message.data }, to);
      return sent && !findEnvelope(message.data) ? { ...sent, ts: message.$createdAt } : sent;
    })
    .filter((message): message is Envelope => message !== null)
    .reverse();
}
