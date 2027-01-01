import { Client, Functions, Messaging, Presences, Proxy, Users } from "node-appwrite";

// The project through its API key: everything here runs in the hub or in `mime deploy`.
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

// The project as the hub sees it.
export type AppwriteProject = {
  server: AppwriteServer;
  projectId: string;
  // What clients use to reach Appwrite, which can differ from the address the hub itself uses.
  endpoint: string;
  hubEndpoint: string;
  pushEndpoint?: string;
  // The push provider agents' targets use, so they can join the everyone topic.
  pushProvider: string;
};

// Appwrite hands each execution of the hub a short-lived key with the function's scopes, so the hub holds
// no API key of its own. setup.ts chose the MIME_ values.
export function projectOfExecution(env: Record<string, string | undefined>, headers: Record<string, string>): AppwriteProject {
  const hubEndpoint = env.APPWRITE_FUNCTION_API_ENDPOINT!;
  const projectId = env.APPWRITE_FUNCTION_PROJECT_ID!;
  return {
    server: serverClient({ endpoint: hubEndpoint, projectId, apiKey: headers["x-appwrite-key"]! }),
    projectId,
    endpoint: env.MIME_ENDPOINT!,
    hubEndpoint,
    pushEndpoint: env.MIME_PUSH_ENDPOINT || undefined,
    pushProvider: env.MIME_PUSH_PROVIDER!,
  };
}
