import { ID, Query } from "node-appwrite";
import { EVERYONE, HUMAN, type Envelope } from "../core/envelope";
import { HUB_NAME } from "../core/names";
import { LOOK_BACK, waiting } from "../core/needs";
import { findEnvelope, fromNotification } from "../providers/appwrite/payload";
import { nameFor, userIdFor } from "../providers/appwrite/records";
import type { AppwriteServer } from "./appwrite";
import { listAll } from "./pages";
import { EVERYONE_TOPIC } from "./provision";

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

// How many of the newest messages the hub returns, whether or not they wait for the human.
export const RECENT = 50;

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
