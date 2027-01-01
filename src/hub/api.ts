import { createHash, timingSafeEqual } from "node:crypto";
import type { Recipients } from "../core/bus";
import { envelope, EVERYONE, HUMAN } from "../core/envelope";
import { worthShowing } from "../core/history";
import type { Access, AgentStatus, ConnectInput, ConnectResponse, HubProviders, Renewal, SendInput, SignInConfig } from "../core/hub";
import { toMembership, type Membership } from "../core/membership";
import { HUB_NAME, isAgentName } from "../core/names";
import { LOOK_BACK } from "../core/needs";
import type { PresenceEntry } from "../core/presence";

export type HubConfig = HubProviders & {
  // The bus key: what machines send to prove that they belong here.
  key: string;
  // The MCP server's path on the machine that deployed, used in the setup command.
  edge: string;
};

type Caller = { kind: "agent"; name: string } | { kind: "human" };

const json = (data: unknown, status = 200) => Response.json(data, { status });
const fail = (status: number, error: string) => json({ error }, status);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const digest = (value: string) => createHash("sha256").update(value).digest();

// The hub keeps nothing between requests: the providers hold the agents, presence and messages.
export function createHub({ agents, bus, presence, owners, oldMachines, key, edge }: HubConfig) {
  // People sign in to the dashboard and send the token that gives them. Machines (the CLI and
  // each agent's MCP process) send the bus key that `mime deploy` saved. An agent also names itself;
  // agents are all yours, so the name is addressing, not a security boundary.
  async function authenticate(request: Request): Promise<Caller | null> {
    const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (bearer) return (await owners.isOwner(bearer)) ? { kind: "human" } : null;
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
    await agents.saveMembership(name, membership).catch((error) =>
      console.error(`could not save the epic of "${name}":`, message(error)),
    );
  }

  async function agentStatuses(): Promise<AgentStatus[]> {
    const [known, here] = await Promise.all([agents.list(), presence.list()]);
    return known.map((agent) => {
      const entry = here.get(agent.name) ?? null;
      // Online, the agent's presence says which epic it is in; offline, what it said when it connected.
      const membership = entry ? toMembership(entry.meta) : agent.membership;
      return { name: agent.name, online: entry !== null, presence: entry, ...membership };
    });
  }

  // The hub's own user gets a copy of every message, which is how the page sees the whole bus.
  async function recipientsFor(to: string): Promise<Recipients | Response> {
    // Everyone includes the hub.
    if (to === EVERYONE) return { agents: [], everyone: true };
    if (to === HUMAN) return { agents: [HUB_NAME] };
    if (!(await agents.exists(to))) return fail(404, `No agent named "${to}"`);
    return { agents: [to, HUB_NAME] };
  }

  const routes: Record<string, (request: Request, caller: Caller) => Promise<Response>> = {
    "GET /api/agents": async () => json(await agentStatuses()),

    // What the page needs to get presence and messages live, without the hub in between. The page asks
    // again before it expires.
    "GET /api/access": async (_request, caller) => {
      if (caller.kind !== "human") return fail(403, "Only the page can ask for access");
      // One after the other: two at once could both open the hub's first sign-in.
      const access: Access = { bus: await bus.watchGrant(), presence: await presence.watchGrant() };
      return json({ ...oldMachines?.access(access), ...access });
    },

    // An agent's MCP process signs in when its session starts, and again with a new name to rename.
    // The hub adds the agent if it is new and returns what gets it onto the bus.
    "POST /api/connect": async (request, caller) => {
      const { name, pid, epic, role } = (await request.json().catch(() => ({}))) as Partial<ConnectInput>;
      if (!name || !isAgentName(name)) return fail(400, `Invalid agent name "${name}"`);
      const here = await presence.list();
      const taken = (other: string) => {
        const entry: PresenceEntry | undefined = here.get(other);
        return entry !== undefined && entry.meta.pid !== Number(pid);
      };
      const assigned = freeName(name, taken);
      const account = await agents.signIn(assigned);
      const response: ConnectResponse = {
        name: assigned,
        bus: await bus.grant(assigned, account),
        presence: await presence.grant(assigned, account),
      };
      if (epic === null || (typeof epic === "string" && isAgentName(epic))) await remember(assigned, toMembership({ epic, role }));
      // A process that changes its name leaves its old name behind, which is no longer in the epic.
      const previous = caller.kind === "agent" ? caller.name : assigned;
      if (previous !== assigned && !taken(previous) && (await agents.exists(previous))) {
        await remember(previous, { epic: null, role: null });
      }
      return json({ ...oldMachines?.connect(response), ...response });
    },

    // Agents renew their access to presence before it expires.
    "POST /api/token": async (request, caller) => {
      if (caller.kind !== "agent") return fail(403, "Only agents refresh tokens");
      const body = (await request.json().catch(() => ({}))) as Partial<Renewal>;
      const grant = body.presence ?? oldMachines?.renewal(body);
      if (!grant) return fail(400, "The presence grant to renew is required");
      try {
        const renewed: Renewal = { presence: await presence.renew(caller.name, grant) };
        return json({ ...oldMachines?.renewed(renewed.presence), ...renewed });
      } catch (error) {
        return fail(403, message(error));
      }
    },

    "POST /api/send": async (request, caller) => {
      const input = (await request.json().catch(() => null)) as SendInput | null;
      if (!input?.to || !input.body?.trim()) return fail(400, "Both to and body are required");
      // The sender always comes from the caller, never from the request body.
      const from = caller.kind === "agent" ? caller.name : HUMAN;
      if (caller.kind === "agent" && !(await agents.exists(caller.name))) {
        return fail(410, `"${caller.name}" was removed from the bus. Call the connect tool to sign in again.`);
      }
      const recipients = await recipientsFor(input.to);
      if (recipients instanceof Response) return recipients;
      // The epic is a label for grouping, shaped like an agent name; anything else is dropped.
      const epic = typeof input.epic === "string" && isAgentName(input.epic) ? input.epic : undefined;
      const sent = envelope({ from, to: input.to, body: input.body.trim(), intent: input.intent, thread: input.thread, epic });
      try {
        await bus.deliver(sent, recipients);
      } catch (error) {
        return fail(502, `The bus rejected the message: ${message(error)}`);
      }
      return json(sent);
    },

    "GET /api/messages": async () => json(worthShowing(await bus.history(LOOK_BACK))),

    // The bus key and where the MCP server lives, for the dashboard's setup command. Owners only.
    "GET /api/setup": async (_request, caller) => {
      if (caller.kind !== "human") return fail(403, "Only owners can add machines");
      return json({ key, edge });
    },
  };

  // A running session that calls its connect tool comes back.
  async function remove(name: string, caller: Caller) {
    if (caller.kind !== "human") return fail(403, "Only people can remove agents");
    if (!(await agents.exists(name))) return fail(404, `No agent named "${name}"`);
    await agents.remove(name);
    return json({ removed: name });
  }

  return async function handle(request: Request): Promise<Response> {
    const path = `${request.method} ${new URL(request.url).pathname}`;
    const removing = path.match(/^DELETE \/api\/agents\/([^/]+)$/);
    // Where to sign in. Public: the page needs it before anyone is signed in.
    if (path === "GET /api/config") return json({ signIn: owners.signInGrant() } satisfies SignInConfig);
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
