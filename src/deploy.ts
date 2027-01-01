import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { AppwriteException, Query, Runtime } from "node-appwrite";
import { InputFile } from "node-appwrite/file";
import type { ProjectKeyScopes } from "node-appwrite";
import { HUB_NAME } from "./core/names";
import { hubJwt, joinEveryone, listAgents } from "./lib/agents";
import { loadWebSdk, serverClient, type AppwriteServer } from "./lib/appwrite";
import { loadDeployEnv, type DeployEnv } from "./lib/env";
import { ensureEveryoneTopic, ensurePushProvider } from "./lib/provision";
import { harness } from "./providers/active";

const FUNCTION_ID = "mistermime-hub";
const ROOT = resolve(import.meta.dir, "..");
const BUILD = join(ROOT, "build");
export const EDGE = join(ROOT, "src/mcp/edge.ts");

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

const log = (...args: unknown[]) => console.log("[deploy]", ...args);

// Agents can't receive anything if the push broker is unreachable, and the SDK only reports that as a
// silent reconnect loop. Check it before deploying and say what to fix.
async function checkPushBroker(server: AppwriteServer, env: DeployEnv) {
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

// The function bundle: the hub as one Node module, plus the built dashboard next to it.
export async function build(out = BUILD) {
  const bundle = join(out, "function");
  rmSync(out, { recursive: true, force: true });
  const hub = await Bun.build({
    entrypoints: [join(ROOT, "src/hub/function.ts")],
    outdir: bundle,
    naming: "main.js",
    target: "node",
    format: "esm",
    minify: true,
  });
  const ui = await Bun.build({ entrypoints: [join(ROOT, "src/hub/ui/index.html")], outdir: join(bundle, "ui"), minify: true });
  for (const result of [hub, ui]) {
    if (!result.success) throw new AggregateError(result.logs, "Build failed");
  }
  writeFileSync(join(bundle, "package.json"), JSON.stringify({ type: "module", main: "main.js" }));
  const archive = join(out, "function.tar.gz");
  const tar = spawnSync("tar", ["-czf", archive, "-C", bundle, "."], { encoding: "utf8" });
  if (tar.status !== 0) throw new Error(`tar failed: ${tar.stderr}`);
  return archive;
}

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
async function hubUrl(server: AppwriteServer, env: DeployEnv) {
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

export async function deploy({ rotateKey = false } = {}) {
  const env = loadDeployEnv();
  const server = serverClient(env);
  log(`project ${env.projectId}`);
  const pushProvider = await ensurePushProvider(server);
  await checkPushBroker(server, env);
  // Everyone already on the bus joins the everyone topic; new agents join when they first connect.
  await ensureEveryoneTopic(server);
  const members = [HUB_NAME, ...(await listAgents(server)).map((agent) => agent.name)];
  for (const name of members) await joinEveryone(server, name, pushProvider);
  log(`${members.length - 1} agents on the everyone topic`);

  const archive = await build();
  log("built the hub and dashboard");
  await ensureFunction(server);
  // One key for the machines on the bus. Kept across deploys so they keep working; rotating it cuts off
  // every other machine until it runs the new setup command from the dashboard.
  const saved = rotateKey ? null : harness.savedConfig()?.key;
  const key = saved ?? randomBytes(24).toString("base64url");
  await setVariables(server, {
    MIME_KEY: key,
    MIME_ENDPOINT: env.endpoint,
    MIME_PUSH_PROVIDER: pushProvider,
    // Where the MCP server lives here, so the dashboard's setup command works as-is on this machine.
    MIME_EDGE: EDGE,
    ...(env.pushEndpoint ? { MIME_PUSH_ENDPOINT: env.pushEndpoint } : {}),
  });
  const deployment = await server.functions.createDeployment({
    functionId: FUNCTION_ID,
    code: InputFile.fromPath(archive, "function.tar.gz"),
    activate: true,
  });
  log(`deployment ${deployment.$id} building…`);
  await waitUntilReady(server, deployment.$id);

  const hub = await hubUrl(server, env);
  harness.register({ hub, key }, process.execPath, EDGE);
  return { hub, key };
}
