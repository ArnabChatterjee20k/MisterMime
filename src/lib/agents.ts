import { AppwriteException, ID, MessagingProviderType, Query } from "node-appwrite";
import type { AppwriteServer } from "./appwrite";
import { EVERYONE_TOPIC } from "./provision";

// Agents are Appwrite users in the user's own project. The prefix and label keep them apart from
// the project's real users. An agent's id is fixed (`mm-<home>`, where home is the folder and branch
// its session runs in), and its name is the user's `name`, so renaming is an update.
const ID_PREFIX = "mm-";
const LABEL = "mistermime";
const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export const HUB_NAME = "hub";

// People with this label can sign in to the dashboard. Labels are alphanumeric only.
export const OWNER_LABEL = "mimeowner";

export type Role = "agent" | "hub";

export const userIdFor = (name: string) => ID_PREFIX + name;

export const nameFor = (userId: string) =>
  userId.startsWith(ID_PREFIX) ? userId.slice(ID_PREFIX.length) : null;

export const isAgentName = (name: string) => NAME.test(name) && name !== HUB_NAME;

// Turns any string into a valid agent name: lowercase, invalid characters become "-", max 32.
export function toAgentName(raw: string) {
  const name = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 32)
    .replace(/[-_]+$/, "");
  return isAgentName(name) ? name : "agent";
}

export function assertAgentName(name: string) {
  if (!NAME.test(name) || name === HUB_NAME) {
    throw new Error(`Invalid agent name "${name}": lowercase letters, digits, - or _, max 32, not "${HUB_NAME}"`);
  }
}

// Agents sign in through the hub, which holds the project's API key. Each Claude Code session runs its
// own MCP process, so that process is the agent: no per-agent token is needed.
async function ensureUser(server: AppwriteServer, userId: string, role: Role, name: () => Promise<string>) {
  try {
    return { user: await server.users.get({ userId }), created: false };
  } catch (error) {
    if (!(error instanceof AppwriteException) || error.code !== 404) throw error;
  }
  const user = await server.users.create({ userId, name: await name() });
  await server.users.updateLabels({ userId, labels: [LABEL, role] });
  return { user, created: true };
}

// Older agents were created before names were stored, so fall back to the id.
const nameOf = (user: { $id: string; name: string }) => user.name || nameFor(user.$id) || user.$id;

// A name another agent already has gets a number: `reviewer-2`.
async function uniqueName(server: AppwriteServer, desired: string, selfId: string) {
  const taken = new Set((await listAgents(server)).filter((agent) => agent.id !== selfId).map((agent) => agent.name));
  if (!taken.has(desired)) return desired;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = desired.slice(0, 32 - suffix.length) + suffix;
    if (!taken.has(candidate)) return candidate;
  }
}

// A JWT lasts at most an hour, so holders refresh it well before then.
export const JWT_SECONDS = 3600;
export const JWT_REFRESH_MS = 45 * 60 * 1000;

// Credentials for one running client. Push uses the session: it outlives reconnects, and the SDK
// reuses the original CONNECT credentials when mqtt.js reconnects on its own. Realtime uses the
// JWT: the SDK sends it in the socket URL, so the connection is authenticated during the handshake.
// A session would go in a separate message after `connected`, which the presence frame can beat.
// Previous sessions are removed so restarts do not pile them up.
// An agent that already exists keeps the name it has, so a rename survives restarts.
export async function createCredentials(server: AppwriteServer, home: string, desiredName: string, providerId: string) {
  const userId = userIdFor(home);
  const { user } = await ensureUser(server, userId, "agent", () => uniqueName(server, desiredName, userId));
  await joinEveryone(server, userId, providerId);
  await server.users.deleteSessions({ userId });
  const session = await server.users.createSession({ userId });
  const { jwt } = await server.users.createJWT({ userId, sessionId: session.$id, duration: JWT_SECONDS });
  return { userId, name: nameOf(user), sessionId: session.$id, secret: session.secret, jwt };
}

export class NameTaken extends Error {}

// Renaming changes only the user's name: same id, session, topic subscription and history.
export async function renameAgent(server: AppwriteServer, userId: string, name: string) {
  assertAgentName(name);
  if ((await uniqueName(server, name, userId)) !== name) throw new NameTaken(`Another agent is already called "${name}"`);
  await server.users.updateName({ userId, name });
  return name;
}

// Puts an agent on the everyone topic. Appwrite's push provider publishes to the broker topic named
// by the target's identifier, so the target points at the agent's own `users/<id>` topic, the one its
// session already listens on. Safe to call again: existing records are kept.
export async function joinEveryone(server: AppwriteServer, userId: string, providerId: string) {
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

// A JWT for the hub's own user, so the page can read presence and receive messages straight from
// Appwrite. Made from that user's most recent session; one is created only if none exists. Nothing is
// kept in memory, so the hub stays stateless.
export async function hubJwt(server: AppwriteServer) {
  const userId = userIdFor(HUB_NAME);
  await ensureUser(server, userId, "hub", async () => HUB_NAME);
  try {
    return (await server.users.createJWT({ userId, duration: JWT_SECONDS })).jwt;
  } catch {
    const session = await server.users.createSession({ userId });
    return (await server.users.createJWT({ userId, sessionId: session.$id, duration: JWT_SECONDS })).jwt;
  }
}

export async function refreshJwt(server: AppwriteServer, userId: string, sessionId: string) {
  const { jwt } = await server.users.createJWT({ userId, sessionId, duration: JWT_SECONDS });
  return jwt;
}

export type AgentRecord = { id: string; name: string; createdAt: string };

const isAgent = (user: { labels: string[] }) => user.labels.includes(LABEL) && user.labels.includes("agent");
const toRecord = (user: { $id: string; name: string; $createdAt: string }): AgentRecord => ({
  id: user.$id,
  name: nameOf(user),
  createdAt: user.$createdAt,
});

export async function listAgents(server: AppwriteServer): Promise<AgentRecord[]> {
  const { users } = await server.users.list({
    queries: [Query.startsWith("$id", ID_PREFIX), Query.limit(100)],
  });
  return users.filter(isAgent).map(toRecord);
}

export async function getAgent(server: AppwriteServer, userId: string): Promise<AgentRecord | null> {
  const user = await server.users.get({ userId }).catch(() => null);
  return user && isAgent(user) ? toRecord(user) : null;
}

// Agents are addressed by name.
export async function findAgent(server: AppwriteServer, name: string) {
  return (await listAgents(server)).find((agent) => agent.name === name) ?? null;
}

// Dashboard owners are ordinary users of the project with OWNER_LABEL. A new owner gets an account with
// the given password; an existing user just gains the label.
export async function addOwner(server: AppwriteServer, email: string, password: () => Promise<string>) {
  const { users } = await server.users.list({ queries: [Query.equal("email", [email]), Query.limit(1)] });
  const user = users[0] ?? (await server.users.create({ userId: ID.unique(), email, password: await password() }));
  if (!user.labels.includes(OWNER_LABEL)) {
    await server.users.updateLabels({ userId: user.$id, labels: [...user.labels, OWNER_LABEL] });
  }
  return { created: !users[0] };
}

export async function removeOwner(server: AppwriteServer, email: string) {
  const { users } = await server.users.list({ queries: [Query.equal("email", [email]), Query.limit(1)] });
  const user = users[0];
  if (!user?.labels.includes(OWNER_LABEL)) return false;
  await server.users.updateLabels({ userId: user.$id, labels: user.labels.filter((label) => label !== OWNER_LABEL) });
  return true;
}

export async function listOwners(server: AppwriteServer) {
  const { users } = await server.users.list({ queries: [Query.contains("labels", [OWNER_LABEL]), Query.limit(100)] });
  return users.map((user) => user.email);
}

export async function removeAgent(server: AppwriteServer, userId: string) {
  await server.users.delete({ userId });
}
