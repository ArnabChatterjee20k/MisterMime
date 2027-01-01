import { AppwriteException } from "node-appwrite";
import type { Grant } from "../../core/grant";
import { HUB_NAME } from "../../core/names";
import { APPWRITE, type AccountData } from "./grants";
import { AGENT_LABEL, JWT_SECONDS, userIdFor } from "./records";
import type { AppwriteServer } from "./server";

// The Appwrite users that agents and the hub sign in as. Agents sign in through the hub, which holds the
// project's API key. Each session runs its own MCP process, so that process is the agent: no per-agent
// token is needed.
export async function ensureUser(server: AppwriteServer, name: string, role: "agent" | "hub") {
  const userId = userIdFor(name);
  try {
    return await server.users.get({ userId });
  } catch (error) {
    if (!(error instanceof AppwriteException) || error.code !== 404) throw error;
  }
  const user = await server.users.create({ userId, name });
  await server.users.updateLabels({ userId, labels: [AGENT_LABEL, role] });
  return user;
}

export async function openSession(server: AppwriteServer, name: string): Promise<AccountData> {
  const userId = userIdFor(name);
  const session = await server.users.createSession({ userId });
  return { userId, sessionId: session.$id, secret: session.secret };
}

// The session the agent signed in with. When another vendor keeps the agents, Appwrite opens its own.
export async function sessionOf(server: AppwriteServer, name: string, account: Grant) {
  if (account.provider === APPWRITE) return account.data as AccountData;
  await ensureUser(server, name, "agent");
  return openSession(server, name);
}

// Rejects when that session was ended, as it is when the agent signs in again.
export async function jwtFor(server: AppwriteServer, name: string, sessionId: string) {
  return (await server.users.createJWT({ userId: userIdFor(name), sessionId, duration: JWT_SECONDS })).jwt;
}

// A JWT for the hub's own user, so the page can read presence and receive messages straight from
// Appwrite. Made from that user's most recent session; one is created only if none exists. Nothing is
// kept in memory, so the hub stays stateless.
export async function hubJwt(server: AppwriteServer) {
  await ensureUser(server, HUB_NAME, "hub");
  try {
    return (await server.users.createJWT({ userId: userIdFor(HUB_NAME), duration: JWT_SECONDS })).jwt;
  } catch {
    return jwtFor(server, HUB_NAME, (await openSession(server, HUB_NAME)).sessionId);
  }
}
