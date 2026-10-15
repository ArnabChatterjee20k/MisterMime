import { Client, Functions, Messaging, Presences, Proxy, Users } from "node-appwrite";

export function serverClient(env: { endpoint: string; projectId: string; apiKey: string }) {
  const client = new Client().setEndpoint(env.endpoint).setProject(env.projectId).setKey(env.apiKey);
  return {
    users: new Users(client),
    messaging: new Messaging(client),
    presences: new Presences(client),
    functions: new Functions(client),
    proxy: new Proxy(client),
  };
}

export type AppwriteServer = ReturnType<typeof serverClient>;

// The web SDK carries Push (MQTT) and Realtime. It must load after the runtime shim.
export async function loadWebSdk() {
  await import("./shim");
  return import("appwrite");
}

export type WebSdk = Awaited<ReturnType<typeof loadWebSdk>>;
export type WebClient = InstanceType<WebSdk["Client"]>;

export type ClientConfig = {
  endpoint: string;
  projectId: string;
  pushEndpoint?: string;
  secret: string;
  jwt: string;
  pushClientId: string;
};

// Push and Realtime need different credentials (see createCredentials), and the SDK prefers a JWT
// over a session whenever both are set, so each gets its own client.
export async function agentClients(config: ClientConfig) {
  const sdk = await loadWebSdk();
  const push = new sdk.Client()
    .setEndpoint(config.endpoint)
    .setProject(config.projectId)
    .setSession(config.secret)
    // The broker keys its offline-replay cursor on this id, so it must stay stable per agent.
    .setPushClientId(config.pushClientId);
  if (config.pushEndpoint) push.setPushEndpoint(config.pushEndpoint);
  const realtime = new sdk.Client().setEndpoint(config.endpoint).setProject(config.projectId).setJWT(config.jwt);
  return { sdk, push, realtime };
}
