import { createHash, timingSafeEqual } from "node:crypto";
import { HUB_NAME, isAgentName } from "../core/names";
import { agentExists, createCredentials, hubJwt, listAgents, refreshJwt, removeAgent, saveMembership } from "../lib/agents";
import type { AppwriteServer } from "../lib/appwrite";
import type { AgentStatus, ConnectInput, SendInput } from "../core/hub";
import type { ConnectResponse } from "../lib/hub-client";
import { envelope, EVERYONE, HUMAN } from "../core/envelope";
import { deliver, history } from "../lib/messages";
import { toMembership, type Membership } from "../core/membership";
import type { PresenceEntry } from "../core/presence";
import { listPresence } from "../lib/presence";

export type HubConfig = {
  server: AppwriteServer;
  // What clients use to reach Appwrite, which can differ from the address the hub itself uses.
  endpoint: string;
  projectId: string;
  pushEndpoint?: string;
  key: string;
  // The push provider agents' targets use, so they can join the everyone topic.
  pushProvider: string;
  // The MCP server's path on the machine that deployed, used in the setup command.
  edge: string;
  // True when the JWT belongs to a user allowed into the dashboard (see OWNER_LABEL).
  isOwner: (jwt: string) => Promise<boolean>;
};

type Caller = { kind: "agent"; name: string } | { kind: "human" };

const json = (data: unknown, status = 200) => Response.json(data, { status });
const fail = (status: number, error: string) => json({ error }, status);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const digest = (value: string) => createHash("sha256").update(value).digest();

// The hub keeps nothing between requests: Appwrite holds the agents (users), presence and messages.
export function createHub({ server, endpoint, projectId, pushEndpoint, key, pushProvider, edge, isOwner }: HubConfig) {
  // People sign in to the dashboard with their Appwrite account and send its JWT. Machines (the CLI and
  // each agent's MCP process) send the bus key that `mime deploy` saved. An agent also names itself;
  // agents are all yours, so the name is addressing, not a security boundary.
  async function authenticate(request: Request): Promise<Caller | null> {
    const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (bearer) return (await isOwner(bearer)) ? { kind: "human" } : null;
    const given = request.headers.get("x-mime-key") ?? "";
    if (!timingSafeEqual(digest(given), digest(key))) return null;
    const agent = request.headers.get("x-mime-agent");
    if (agent) return isAgentName(agent) ? { kind: "agent", name: agent } : null;
    return { kind: "human" };
  }

  // A name is free unless another live session holds it. The same process asking again keeps its name.
  function freeName(desired: string, taken: (name: string) => boolean) {
    if (!taken(desired)) return desired;
    for (let n = 2; ; n++) {
      const suffix = `-${n}`;
      const candidate = desired.slice(0, 32 - suffix.length) + suffix;
      if (!taken(candidate)) return candidate;
    }
  }

  // An agent can work without this: only where it's shown while offline depends on it.
  async function remember(name: string, membership: Membership) {
    await saveMembership(server, name, membership).catch((error) =>
      console.error(`could not save the epic of "${name}":`, message(error)),
    );
  }

  async function agentStatuses(): Promise<AgentStatus[]> {
    const [agents, presence] = await Promise.all([listAgents(server), listPresence(server)]);
    return agents.map((agent) => {
      const entry = presence.get(agent.name) ?? null;
      // Online, the agent's presence says which epic it is in; offline, what it said when it connected.
      const membership = entry ? toMembership(entry.meta) : agent.membership;
      return { name: agent.name, online: entry !== null, presence: entry, ...membership };
    });
  }

  // The hub's own user gets a copy of every message, which is how the page sees the whole bus.
  async function recipientsFor(to: string): Promise<{ users: string[]; everyone?: boolean } | Response> {
    // The hub's user is on the everyone topic too.
    if (to === EVERYONE) return { users: [], everyone: true };
    if (to === HUMAN) return { users: [HUB_NAME] };
    if (!(await agentExists(server, to))) return fail(404, `No agent named "${to}"`);
    return { users: [to, HUB_NAME] };
  }

  const routes: Record<string, (request: Request, caller: Caller) => Promise<Response>> = {
    "GET /api/agents": async () => json(await agentStatuses()),

    // What the page needs to talk to Appwrite directly: presence over Realtime and messages over Push,
    // as the hub's user. The JWT lasts an hour; the page asks again before then.
    "GET /api/access": async (_request, caller) => {
      if (caller.kind !== "human") return fail(403, "Only the page can ask for access");
      return json({ endpoint, projectId, pushEndpoint, jwt: await hubJwt(server) });
    },

    // An agent's MCP process signs in when its session starts, and again with a new name to rename.
    // The hub creates the Appwrite user if needed and returns that agent's credentials.
    "POST /api/connect": async (request, caller) => {
      const { name, pid, epic, role } = (await request.json().catch(() => ({}))) as Partial<ConnectInput>;
      if (!name || !isAgentName(name)) return fail(400, `Invalid agent name "${name}"`);
      const presence = await listPresence(server);
      const taken = (other: string) => {
        const entry: PresenceEntry | undefined = presence.get(other);
        return entry !== undefined && entry.meta.pid !== Number(pid);
      };
      const assigned = freeName(name, taken);
      const credentials = await createCredentials(server, assigned, pushProvider);
      if (epic === null || (typeof epic === "string" && isAgentName(epic))) await remember(assigned, toMembership({ epic, role }));
      // A process that changes its name leaves its old user behind, which is no longer in the epic.
      const previous = caller.kind === "agent" ? caller.name : assigned;
      if (previous !== assigned && !taken(previous) && (await agentExists(server, previous))) {
        await remember(previous, { epic: null, role: null });
      }
      const response: ConnectResponse = {
        name: assigned,
        endpoint,
        projectId,
        pushEndpoint,
        ...credentials,
        pushClientId: `mime-${assigned}`,
      };
      return json(response);
    },

    // Agents refresh their Realtime JWT before it expires.
    "POST /api/token": async (request, caller) => {
      if (caller.kind !== "agent") return fail(403, "Only agents refresh tokens");
      const { sessionId } = (await request.json().catch(() => ({}))) as { sessionId?: string };
      if (!sessionId) return fail(400, "sessionId is required");
      try {
        return json({ jwt: await refreshJwt(server, caller.name, sessionId) });
      } catch (error) {
        return fail(403, message(error));
      }
    },

    "POST /api/send": async (request, caller) => {
      const input = (await request.json().catch(() => null)) as SendInput | null;
      if (!input?.to || !input.body?.trim()) return fail(400, "Both to and body are required");
      // The sender always comes from the caller, never from the request body.
      const from = caller.kind === "agent" ? caller.name : HUMAN;
      if (caller.kind === "agent" && !(await agentExists(server, caller.name))) {
        return fail(410, `"${caller.name}" was removed from the bus. Call the connect tool to sign in again.`);
      }
      const recipients = await recipientsFor(input.to);
      if (recipients instanceof Response) return recipients;
      // The epic is a label for grouping, shaped like an agent name; anything else is dropped.
      const epic = typeof input.epic === "string" && isAgentName(input.epic) ? input.epic : undefined;
      const sent = envelope({ from, to: input.to, body: input.body.trim(), intent: input.intent, thread: input.thread, epic });
      try {
        await deliver(server, sent, recipients);
      } catch (error) {
        return fail(502, `Appwrite rejected the push: ${message(error)}`);
      }
      return json(sent);
    },

    "GET /api/messages": async () => json(await history(server)),

    // The bus key and where the MCP server lives, for the dashboard's setup command. Owners only.
    "GET /api/setup": async (_request, caller) => {
      if (caller.kind !== "human") return fail(403, "Only owners can add machines");
      return json({ key, edge });
    },
  };

  // Removes an agent: its user, sessions and everyone-topic subscription. A running session that
  // calls its connect tool comes back.
  async function remove(name: string, caller: Caller) {
    if (caller.kind !== "human") return fail(403, "Only people can remove agents");
    if (!(await agentExists(server, name))) return fail(404, `No agent named "${name}"`);
    await removeAgent(server, name);
    return json({ removed: name });
  }

  return async function handle(request: Request): Promise<Response> {
    const path = `${request.method} ${new URL(request.url).pathname}`;
    const removing = path.match(/^DELETE \/api\/agents\/([^/]+)$/);
    // Where to sign in. Public: the page needs it before anyone is signed in.
    if (path === "GET /api/config") return json({ endpoint, projectId });
    const route: ((request: Request, caller: Caller) => Promise<Response>) | undefined = removing
      ? (_request, caller) => remove(decodeURIComponent(removing[1]!), caller)
      : routes[path];
    if (!route) return fail(404, "Not found");
    const caller = await authenticate(request);
    if (!caller) {
      const machine = !request.headers.has("authorization");
      return fail(401, machine ? "Wrong or missing bus key. Run the setup command from the dashboard again." : "Sign in as a MisterMime owner");
    }
    try {
      return await route(request, caller);
    } catch (error) {
      return fail(500, message(error));
    }
  };
}
