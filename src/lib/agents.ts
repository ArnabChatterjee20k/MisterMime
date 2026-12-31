import { AppwriteException, ID, MessagingProviderType, Query } from "node-appwrite";
import type { AppwriteServer } from "./appwrite";
import { toMembership, type Membership } from "./membership";
import { listAll } from "./pages";
import { EVERYONE_TOPIC } from "./provision";

// Agents are Appwrite users in the user's own project. The prefix and label keep them apart from
// the project's real users.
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
async function ensureUser(server: AppwriteServer, name: string, role: Role) {
  const userId = userIdFor(name);
  try {
    return await server.users.get({ userId });
  } catch (error) {
    if (!(error instanceof AppwriteException) || error.code !== 404) throw error;
  }
  const user = await server.users.create({ userId, name });
  await server.users.updateLabels({ userId, labels: [LABEL, role] });
  return user;
}

// A JWT lasts at most an hour, so holders refresh it well before then.
export const JWT_SECONDS = 3600;
export const JWT_REFRESH_MS = 45 * 60 * 1000;

// Credentials for one running client. Push uses the session: it outlives reconnects, and the SDK
// reuses the original CONNECT credentials when mqtt.js reconnects on its own. Realtime uses the
// JWT: the SDK sends it in the socket URL, so the connection is authenticated during the handshake.
// A session would go in a separate message after `connected`, which the presence frame can beat.
// Previous sessions are removed so restarts do not pile them up.
export async function createCredentials(server: AppwriteServer, name: string, providerId: string) {
  await ensureUser(server, name, "agent");
  await joinEveryone(server, name, providerId);
  const userId = userIdFor(name);
  await server.users.deleteSessions({ userId });
  const session = await server.users.createSession({ userId });
  const { jwt } = await server.users.createJWT({ userId, sessionId: session.$id, duration: JWT_SECONDS });
  return { userId, sessionId: session.$id, secret: session.secret, jwt };
}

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

// A JWT for the hub's own user, so the page can read presence and receive messages straight from
// Appwrite. Made from that user's most recent session; one is created only if none exists. Nothing is
// kept in memory, so the hub stays stateless.
export async function hubJwt(server: AppwriteServer) {
  await ensureUser(server, HUB_NAME, "hub");
  const userId = userIdFor(HUB_NAME);
  try {
    return (await server.users.createJWT({ userId, duration: JWT_SECONDS })).jwt;
  } catch {
    const session = await server.users.createSession({ userId });
    return (await server.users.createJWT({ userId, sessionId: session.$id, duration: JWT_SECONDS })).jwt;
  }
}

export async function refreshJwt(server: AppwriteServer, name: string, sessionId: string) {
  const { jwt } = await server.users.createJWT({ userId: userIdFor(name), sessionId, duration: JWT_SECONDS });
  return jwt;
}

// An agent's epic and role are kept in its user's preferences, so they outlive its presence and go when
// the agent is removed. Preferences come back with the user, so listing agents costs nothing extra.
const storedMembership = (prefs: Record<string, unknown> | undefined) => toMembership({ epic: prefs?.mimeEpic, role: prefs?.mimeRole });

export async function saveMembership(server: AppwriteServer, name: string, membership: Membership) {
  const userId = userIdFor(name);
  const prefs = await server.users.getPrefs<Record<string, unknown>>({ userId });
  const before = storedMembership(prefs);
  if (before.epic === membership.epic && before.role === membership.role) return;
  // Appwrite replaces all preferences at once, so everything else stored there is sent back.
  const { mimeEpic: _epic, mimeRole: _role, ...others } = prefs;
  await server.users.updatePrefs({
    userId,
    prefs: {
      ...others,
      ...(membership.epic ? { mimeEpic: membership.epic } : {}),
      ...(membership.role ? { mimeRole: membership.role } : {}),
    },
  });
}

export type AgentRecord = { name: string; createdAt: string; membership: Membership };

export async function listAgents(server: AppwriteServer): Promise<AgentRecord[]> {
  const users = await listAll(
    async (queries) => (await server.users.list({ queries })).users,
    [Query.startsWith("$id", ID_PREFIX)],
  );
  return users
    .filter((user) => user.labels.includes(LABEL) && user.labels.includes("agent"))
    .map((user) => ({ name: nameFor(user.$id)!, createdAt: user.$createdAt, membership: storedMembership(user.prefs) }));
}

export async function agentExists(server: AppwriteServer, name: string) {
  if (!NAME.test(name)) return false;
  try {
    const user = await server.users.get({ userId: userIdFor(name) });
    return user.labels.includes("agent");
  } catch {
    return false;
  }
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

export async function removeAgent(server: AppwriteServer, name: string) {
  await server.users.delete({ userId: userIdFor(name) });
}
