import { createHash, timingSafeEqual } from "node:crypto";
import { createCredentials, findAgent, getAgent, HUB_NAME, hubJwt, isAgentName, listAgents, NameTaken, refreshJwt, removeAgent, renameAgent, userIdFor } from "../lib/agents";
import type { AppwriteServer } from "../lib/appwrite";
import type { AgentStatus, ConnectResponse, SendInput } from "../lib/hub-client";
import { deliver, envelope, EVERYONE, history, HUMAN } from "../lib/messages";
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

type Caller = { kind: "agent"; id: string } | { kind: "human" };

const HUB_ID = userIdFor(HUB_NAME);

const json = (data: unknown, status = 200) => Response.json(data, { status });
const fail = (status: number, error: string) => json({ error }, status);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const digest = (value: string) => createHash("sha256").update(value).digest();

// The hub keeps nothing between requests: Appwrite holds the agents (users), presence and messages.
export function createHub({ server, endpoint, projectId, pushEndpoint, key, pushProvider, edge, isOwner }: HubConfig) {
  // People sign in to the dashboard with their Appwrite account and send its JWT. Machines (the CLI and
  // each agent's MCP process) send the bus key that `mime deploy` saved. An agent also gives its id;
  // agents are all yours, so that is addressing, not a security boundary.
  async function authenticate(request: Request): Promise<Caller | null> {
    const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (bearer) return (await isOwner(bearer)) ? { kind: "human" } : null;
    const given = request.headers.get("x-mime-key") ?? "";
    if (!timingSafeEqual(digest(given), digest(key))) return null;
    const agent = request.headers.get("x-mime-agent");
    if (!agent) return { kind: "human" };
    // Sessions started before ids and names were split send their name, which was their id's suffix.
    const id = agent.startsWith("mm-") ? agent : userIdFor(agent);
    return /^mm-[a-z0-9][a-z0-9_-]{0,31}$/.test(id) && id !== HUB_ID ? { kind: "agent", id } : null;
  }

  // A home (folder and branch) is free unless another live session runs there. The same process
  // asking again keeps it; a second session in the same place becomes `<home>-2`.
  async function freeHome(desired: string, pid: number) {
    const presence = await listPresence(server);
    const taken = (home: string) => {
      const entry = presence.get(userIdFor(home));
      return entry !== undefined && entry.meta.pid !== pid;
    };
    if (!taken(desired)) return desired;
    for (let n = 2; ; n++) {
      const suffix = `-${n}`;
      const candidate = desired.slice(0, 32 - suffix.length) + suffix;
      if (!taken(candidate)) return candidate;
    }
  }

  async function agentStatuses(): Promise<AgentStatus[]> {
    const [agents, presence] = await Promise.all([listAgents(server), listPresence(server)]);
    return agents.map((agent) => {
      const entry = presence.get(agent.id) ?? null;
      return { id: agent.id, name: agent.name, online: entry !== null, presence: entry };
    });
  }

  // The hub's own user gets a copy of every message, which is how the page sees the whole bus.
  async function recipientsFor(to: string): Promise<{ users: string[]; everyone?: boolean } | Response> {
    // The hub's user is on the everyone topic too.
    if (to === EVERYONE) return { users: [], everyone: true };
    if (to === HUMAN) return { users: [HUB_ID] };
    const agent = await findAgent(server, to);
    if (!agent) return fail(404, `No agent named "${to}"`);
    return { users: [agent.id, HUB_ID] };
  }

  const routes: Record<string, (request: Request, caller: Caller) => Promise<Response>> = {
    "GET /api/agents": async () => json(await agentStatuses()),

    // What the page needs to talk to Appwrite directly: presence over Realtime and messages over Push,
    // as the hub's user. The JWT lasts an hour; the page asks again before then.
    "GET /api/access": async (_request, caller) => {
      if (caller.kind !== "human") return fail(403, "Only the page can ask for access");
      return json({ endpoint, projectId, pushEndpoint, jwt: await hubJwt(server) });
    },

    // An agent's MCP process signs in when its session starts, and again with its connect tool. This is
    // an upsert: the Appwrite user is created if it doesn't exist (named `name`), otherwise it keeps
    // the name it has.
    "POST /api/connect": async (request) => {
      const body = (await request.json().catch(() => ({}))) as { home?: string; name?: string; pid?: number };
      // Sessions started before ids and names were split send only `name`, which was their home.
      const home = body.home ?? body.name;
      const name = body.home ? body.name : undefined;
      const pid = body.pid;
      if (!home || !isAgentName(home)) return fail(400, `Invalid agent home "${home}"`);
      if (name !== undefined && !isAgentName(name)) return fail(400, `Invalid agent name "${name}"`);
      const assigned = await freeHome(home, Number(pid));
      const credentials = await createCredentials(server, assigned, name ?? assigned, pushProvider);
      const response: ConnectResponse = {
        endpoint,
        projectId,
        pushEndpoint,
        ...credentials,
        // The broker keys its offline-replay cursor on this, so it follows the id, not the name.
        pushClientId: `mime-${assigned}`,
      };
      return json(response);
    },

    // Renaming is an update of the agent's user, never a new agent.
    "POST /api/name": async (request, caller) => {
      if (caller.kind !== "agent") return fail(403, "Only agents rename themselves");
      const { name } = (await request.json().catch(() => ({}))) as { name?: string };
      if (!name || !isAgentName(name)) return fail(400, `Invalid agent name "${name}"`);
      if (!(await getAgent(server, caller.id))) return fail(410, "You were removed from the bus. Call the connect tool to sign in again.");
      try {
        return json({ name: await renameAgent(server, caller.id, name) });
      } catch (error) {
        return fail(error instanceof NameTaken ? 409 : 500, message(error));
      }
    },

    // Agents refresh their Realtime JWT before it expires.
    "POST /api/token": async (request, caller) => {
      if (caller.kind !== "agent") return fail(403, "Only agents refresh tokens");
      const { sessionId } = (await request.json().catch(() => ({}))) as { sessionId?: string };
      if (!sessionId) return fail(400, "sessionId is required");
      try {
        return json({ jwt: await refreshJwt(server, caller.id, sessionId) });
      } catch (error) {
        return fail(403, message(error));
      }
    },

    "POST /api/send": async (request, caller) => {
      const input = (await request.json().catch(() => null)) as SendInput | null;
      if (!input?.to || !input.body?.trim()) return fail(400, "Both to and body are required");
      // The sender always comes from the caller, never from the request body.
      const agent = caller.kind === "agent" ? await getAgent(server, caller.id) : null;
      if (caller.kind === "agent" && !agent) return fail(410, "You were removed from the bus. Call the connect tool to sign in again.");
      const from = agent?.name ?? HUMAN;
      const recipients = await recipientsFor(input.to);
      if (recipients instanceof Response) return recipients;
      const sent = envelope({ from, to: input.to, body: input.body.trim(), intent: input.intent, thread: input.thread });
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
    const agent = await findAgent(server, name);
    if (!agent) return fail(404, `No agent named "${name}"`);
    await removeAgent(server, agent.id);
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
