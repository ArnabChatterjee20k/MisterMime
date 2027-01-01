import { Query } from "node-appwrite";
import type { Log } from "../../core/bus";
import type { Setup } from "../../core/host";
import { HUB_NAME } from "../../core/names";
import { hubJwt } from "./accounts";
import { appwriteAgents } from "./agents";
import { EVERYONE_TOPIC, joinEveryone } from "./bus";
import { loadWebSdk } from "./client";
import type { AppwriteEnv } from "./env";
import type { AppwriteServer } from "./server";

const PROVIDER_ID = "mistermime-push";

async function ensureEveryoneTopic(server: AppwriteServer) {
  try {
    await server.messaging.getTopic({ topicId: EVERYONE_TOPIC });
  } catch {
    await server.messaging.createTopic({ topicId: EVERYONE_TOPIC, name: "MisterMime: everyone" });
  }
}

// Reuses the project's Appwrite push provider if it has one, otherwise creates it. QoS 1 with a
// 7-day expiry is what lets the broker hold messages for agents that are offline.
async function ensurePushProvider(server: AppwriteServer) {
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

// Agents can't receive anything if the push broker is unreachable, and the SDK only reports that as a
// silent reconnect loop. Check it before deploying and say what to fix.
async function checkPushBroker(server: AppwriteServer, env: AppwriteEnv, log: Log) {
  const sdk = await loadWebSdk();
  const client = new sdk.Client()
    .setEndpoint(env.endpoint)
    .setProject(env.projectId)
    .setJWT(await hubJwt(server))
    .setPushClientId("mime-deploy-check");
  if (env.pushEndpoint) client.setPushEndpoint(env.pushEndpoint);
  const push = new sdk.Push(client);
  const attempt = push.subscribe(() => {}, { retry: false }).then(() => true);
  const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), 6000));
  const reached = await Promise.race([attempt, timeout]).catch(() => false);
  push.close();
  if (reached) return log("push broker reachable");
  log(`WARNING: the push broker is not reachable at ${env.pushEndpoint ?? "the default push.<host> address"}, so agents won't receive messages.`);
  log("Set APPWRITE_PUSH_ENDPOINT in .env (self-hosted dev stack: ws://localhost:9620) and deploy again.");
}

// server.ts reads these settings in the hub.
export const appwriteSetup = (server: AppwriteServer, env: AppwriteEnv): Setup => ({
  async prepare(log) {
    const pushProvider = await ensurePushProvider(server);
    await checkPushBroker(server, env, log);
    // Everyone already on the bus joins the everyone topic; new agents join when they first connect.
    await ensureEveryoneTopic(server);
    const members = [HUB_NAME, ...(await appwriteAgents({ server }).list()).map((agent) => agent.name)];
    for (const name of members) await joinEveryone(server, name, pushProvider);
    log(`${members.length - 1} agents on the everyone topic`);
    return {
      MIME_ENDPOINT: env.endpoint,
      MIME_PUSH_PROVIDER: pushProvider,
      ...(env.pushEndpoint ? { MIME_PUSH_ENDPOINT: env.pushEndpoint } : {}),
    };
  },
});
