import { Query } from "node-appwrite";
import type { AppwriteServer } from "./appwrite";

const PROVIDER_ID = "mistermime-push";

// Every agent's push target is subscribed here, so one push reaches everyone.
export const EVERYONE_TOPIC = "mistermime-everyone";

export async function ensureEveryoneTopic(server: AppwriteServer) {
  try {
    await server.messaging.getTopic({ topicId: EVERYONE_TOPIC });
  } catch {
    await server.messaging.createTopic({ topicId: EVERYONE_TOPIC, name: "MisterMime: everyone" });
  }
}

// Reuses the project's Appwrite push provider if it has one, otherwise creates it. QoS 1 with a
// 7-day expiry is what lets the broker hold messages for agents that are offline.
export async function ensurePushProvider(server: AppwriteServer) {
  const { providers } = await server.messaging.listProviders({
    queries: [Query.equal("provider", ["appwrite"]), Query.limit(1)],
  });
  if (providers[0]) return providers[0].$id;
  const provider = await server.messaging.createAppwriteProvider({
    providerId: PROVIDER_ID,
    name: "MisterMime Push",
    enabled: true,
    qos: 1,
    expiry: 604800,
  });
  return provider.$id;
}
