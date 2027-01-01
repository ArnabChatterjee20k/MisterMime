import { AppwriteException, Query, Runtime, type ProjectKeyScopes } from "node-appwrite";
import { InputFile } from "node-appwrite/file";
import type { Host } from "../../core/host";
import type { AppwriteEnv } from "./env";
import type { AppwriteServer } from "./server";

// Runs the hub as an Appwrite Function of the project.
const FUNCTION_ID = "mistermime-hub";

// What the hub's per-execution key may do: manage agent users and their sessions, send and list
// messages, and read presence.
const SCOPES = [
  "users.read",
  "users.write",
  "sessions.write",
  "messages.read",
  "messages.write",
  "targets.read",
  "targets.write",
  "topics.read",
  "subscribers.read",
  "subscribers.write",
  "providers.read",
  "presences.read",
] as ProjectKeyScopes[];

async function ensureFunction(server: AppwriteServer) {
  const settings = {
    functionId: FUNCTION_ID,
    name: "MisterMime hub",
    runtime: Runtime.Node22,
    // Anyone can reach the function's domain; the hub itself checks the bus key on every API call.
    execute: ["any"],
    entrypoint: "main.js",
    commands: "",
    scopes: SCOPES,
    timeout: 30,
    logging: true,
  };
  try {
    await server.functions.get({ functionId: FUNCTION_ID });
    return await server.functions.update(settings);
  } catch (error) {
    if (!(error instanceof AppwriteException) || error.code !== 404) throw error;
    return await server.functions.create(settings);
  }
}

async function setVariables(server: AppwriteServer, values: Record<string, string>) {
  const { variables } = await server.functions.listVariables({ functionId: FUNCTION_ID });
  for (const [key, value] of Object.entries(values)) {
    const existing = variables.find((variable) => variable.key === key);
    if (existing) await server.functions.updateVariable({ functionId: FUNCTION_ID, variableId: existing.$id, key, value, secret: true });
    else await server.functions.createVariable({ functionId: FUNCTION_ID, variableId: key.toLowerCase().replace(/_/g, "-"), key, value, secret: true });
  }
}

async function waitUntilReady(server: AppwriteServer, deploymentId: string) {
  for (;;) {
    const deployment = await server.functions.getDeployment({ functionId: FUNCTION_ID, deploymentId });
    if (deployment.status === "ready") return;
    if (deployment.status === "failed" || deployment.status === "canceled") {
      throw new Error(`Deployment ${deployment.status}:\n${deployment.buildLogs}`);
    }
    await Bun.sleep(1500);
  }
}

// The function's domain. Appwrite doesn't always make one, so deploy adds one under the stack's
// functions domain, which Appwrite verifies on the spot.
async function hubUrl(server: AppwriteServer, env: AppwriteEnv) {
  const { rules } = await server.proxy.listRules({ queries: [Query.equal("deploymentResourceId", [FUNCTION_ID])] });
  let domain = rules[0]?.domain;
  if (!domain) {
    if (!env.functionsDomain) {
      throw new Error(`The function has no domain. Set APPWRITE_FUNCTIONS_DOMAIN in .env (your stack's _APP_DOMAIN_FUNCTIONS) and deploy again.`);
    }
    domain = `mistermime-${env.projectId}.${env.functionsDomain}`.toLowerCase();
    await server.proxy.createFunctionRule({ domain, functionId: FUNCTION_ID });
  }
  return `${new URL(env.endpoint).protocol}//${domain}`;
}

export const appwriteHost = (server: AppwriteServer, env: AppwriteEnv): Host => ({
  label: `project ${env.projectId}`,
  async publish(archive, settings, log) {
    await ensureFunction(server);
    await setVariables(server, settings);
    const deployment = await server.functions.createDeployment({
      functionId: FUNCTION_ID,
      code: InputFile.fromPath(archive, "function.tar.gz"),
      activate: true,
    });
    log(`deployment ${deployment.$id} building…`);
    await waitUntilReady(server, deployment.$id);
    return hubUrl(server, env);
  },
});
