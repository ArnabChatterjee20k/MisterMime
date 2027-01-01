import { Query } from "node-appwrite";
import type { AgentRecords } from "../../core/agents";
import { toMembership } from "../../core/membership";
import { isAgentName } from "../../core/names";
import { ensureUser, openSession } from "./accounts";
import { APPWRITE } from "./grants";
import { listAll } from "./pages";
import { AGENT_ID_PREFIX, AGENT_LABEL, nameFor, userIdFor } from "./records";
import type { AppwriteServer } from "./server";

// An agent's epic and role are kept in its user's preferences, so they outlive its presence and go when
// the agent is removed. Preferences come back with the user, so listing agents costs nothing extra.
const storedMembership = (prefs: Record<string, unknown> | undefined) => toMembership({ epic: prefs?.mimeEpic, role: prefs?.mimeRole });

// Agents are users of the Appwrite project (see records.ts).
export const appwriteAgents = ({ server }: { server: AppwriteServer }): AgentRecords => ({
  async signIn(name) {
    await ensureUser(server, name, "agent");
    // Previous sessions are removed so restarts do not pile them up.
    await server.users.deleteSessions({ userId: userIdFor(name) });
    return { provider: APPWRITE, data: await openSession(server, name) };
  },

  async exists(name) {
    if (!isAgentName(name)) return false;
    try {
      const user = await server.users.get({ userId: userIdFor(name) });
      return user.labels.includes("agent");
    } catch {
      return false;
    }
  },

  async list() {
    const users = await listAll(
      async (queries) => (await server.users.list({ queries })).users,
      [Query.startsWith("$id", AGENT_ID_PREFIX)],
    );
    return users
      .filter((user) => user.labels.includes(AGENT_LABEL) && user.labels.includes("agent"))
      .map((user) => ({ name: nameFor(user.$id)!, createdAt: user.$createdAt, membership: storedMembership(user.prefs) }));
  },

  async saveMembership(name, membership) {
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
  },

  // Takes its sessions and its everyone-topic subscription along.
  async remove(name) {
    await server.users.delete({ userId: userIdFor(name) });
  },
});
