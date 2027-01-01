import { AppwriteException, ID, MessagingProviderType, Query } from "node-appwrite";
import type { BusServer } from "../../core/bus";
import { EVERYONE, HUMAN, type Envelope } from "../../core/envelope";
import { HUB_NAME } from "../../core/names";
import { hubJwt, sessionOf } from "./accounts";
import { APPWRITE, type PushData, type WatchData } from "./grants";
import { listAll } from "./pages";
import { findEnvelope, fromNotification } from "./payload";
import { nameFor, userIdFor } from "./records";
import type { AppwriteProject, AppwriteServer } from "./server";

// Every agent's push target is subscribed here, so one push reaches everyone.
export const EVERYONE_TOPIC = "mistermime-everyone";

// Puts an agent on the everyone topic. Appwrite's push provider publishes to the broker topic named
// by the target's identifier, so the target points at the agent's own `users/<id>` topic, the one its
// session already listens on. Safe to call again: existing records are kept.
export async function joinEveryone(server: AppwriteServer, name: string, providerId: string) {
  const userId = userIdFor(name);
  // The user id doubles as the target id: unique, and within Appwrite's 36-character limit for any
  // agent name.
  const targetId = userId;
  const exists = (error: unknown) => error instanceof AppwriteException && error.code === 409;
  await server.users
    .createTarget({ userId, targetId, providerType: MessagingProviderType.Push, identifier: `users/${userId}`, providerId })
    .catch((error) => {
      if (!exists(error)) throw error;
    });
  await server.messaging.createSubscriber({ topicId: EVERYONE_TOPIC, subscriberId: userId, targetId }).catch((error) => {
    if (!exists(error)) throw error;
  });
}

// Appwrite Push, which is MQTT. Appwrite Messaging stores every push, and that is the history.
export const appwriteBus = ({ server, endpoint, projectId, pushEndpoint, pushProvider }: AppwriteProject): BusServer => ({
  async grant(name, account) {
    const { secret } = await sessionOf(server, name, account);
    await joinEveryone(server, name, pushProvider);
    // The broker keys its offline-replay cursor on the client id, so it must stay stable per agent.
    const data: PushData = { endpoint, projectId, pushEndpoint, secret, pushClientId: `mime-${name}` };
    return { provider: APPWRITE, data };
  },

  async watchGrant() {
    const data: WatchData = { endpoint, projectId, pushEndpoint, jwt: await hubJwt(server) };
    return { provider: APPWRITE, data };
  },

  // To each recipient's own `users/<id>` topic, or to the everyone topic. The broker holds messages for
  // offline recipients (QoS 1) and replays them when they reconnect.
  async deliver(message, { agents, everyone }) {
    await server.messaging.createPush({
      messageId: ID.unique(),
      topics: everyone ? [EVERYONE_TOPIC] : [],
      users: agents.map(userIdFor),
      title: `${message.from} → ${message.to === EVERYONE ? "everyone" : message.to}`,
      body: message.body.slice(0, 180),
      data: { mime: JSON.stringify(message) },
    });
  },

  async history(limit) {
    const stored = await listAll(
      async (queries) => (await server.messaging.listMessages({ queries })).messages,
      [Query.equal("providerType", ["push"]), Query.orderDesc("$createdAt")],
      limit,
    );
    return stored
      .map((message) => {
        const recipient = nameFor(message.users[0] ?? "");
        const to = message.topics.includes(EVERYONE_TOPIC) ? EVERYONE : !recipient || recipient === HUB_NAME ? HUMAN : recipient;
        const sent = findEnvelope(message.data) ?? fromNotification({ messageId: message.$id, notification: message.data }, to);
        return sent && !findEnvelope(message.data) ? { ...sent, ts: message.$createdAt } : sent;
      })
      .filter((message): message is Envelope => message !== null)
      .reverse();
  },
});
