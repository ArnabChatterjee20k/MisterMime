import { describe, expect, spyOn, test } from "bun:test";
import type { Envelope } from "../core/envelope";
import type { AgentStatus, ConnectInput, ConnectResponse, HubProviders, SendInput } from "../core/hub";
import type { PresenceMeta } from "../core/presence";
import { appwriteAgents } from "../providers/appwrite/agents";
import { appwriteBus } from "../providers/appwrite/bus";
import { fakeAppwrite } from "../providers/appwrite/fake";
import { appwriteOwnerCheck } from "../providers/appwrite/owners";
import { appwritePresence } from "../providers/appwrite/presence";
import { memoryProviders } from "../providers/memory/memory";
import { createHub } from "./api";

// The hub's rules hold whichever providers it runs on, so every test here runs on each.
type Backend = {
  providers: HubProviders;
  // What an agent's own process does to presence.
  online: (name: string, meta: Partial<PresenceMeta>) => Promise<void>;
  offline: (name: string) => Promise<void>;
};

function onAppwrite(): Backend {
  const { server, online, offline } = fakeAppwrite();
  const project = { server, projectId: "project", endpoint: "https://appwrite.example.com/v1", hubEndpoint: "http://appwrite/v1", pushProvider: "push" };
  return {
    providers: { agents: appwriteAgents(project), bus: appwriteBus(project), presence: appwritePresence(project), owners: appwriteOwnerCheck(project) },
    online: async (name, meta) => online(name, meta),
    offline: async (name) => offline(name),
  };
}

function inMemory(): Backend {
  const { hub, machine } = memoryProviders();
  const open = new Map<string, () => Promise<void>>();
  return {
    providers: hub,
    online: async (name, meta) => {
      const grant = await hub.agents.signIn(name);
      const as = { name, status: "online" as const, meta: meta as PresenceMeta };
      open.set(name, (await machine.presenceClient.announce(grant, as, { renew: async () => grant, log: () => {} })).close);
    },
    offline: async (name) => open.get(name)?.(),
  };
}

function setup({ providers, online, offline }: Backend) {
  const handle = createHub({ ...providers, key: "bus-key", edge: "/edge.ts" });
  const call = (method: string, path: string, { as, key = "bus-key", body }: { as?: string; key?: string; body?: unknown } = {}) => {
    const headers = { "x-mime-key": key, ...(as ? { "x-mime-agent": as } : {}) };
    return handle(new Request(`https://hub.example.com${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }));
  };
  const request = async <T>(method: string, path: string, options: { as?: string; body?: unknown } = {}) => {
    const response = await call(method, path, options);
    expect(response.status).toBe(200);
    return (await response.json()) as T;
  };
  return {
    providers,
    online,
    offline,
    call,
    // `as` is the name the process had before, if any.
    connect: (input: ConnectInput, as?: string) => request<ConnectResponse>("POST", "/api/connect", { as, body: input }),
    agents: () => request<AgentStatus[]>("GET", "/api/agents"),
    messages: () => request<Envelope[]>("GET", "/api/messages"),
    send: (body: SendInput, as?: string) => request<Envelope>("POST", "/api/send", { as, body }),
    remove: (name: string) => request("DELETE", `/api/agents/${name}`),
  };
}

const places = (agents: AgentStatus[]) => Object.fromEntries(agents.map(({ name, epic, role }) => [name, epic && `${epic} ${role}`]));

describe.each([
  ["Appwrite", onAppwrite],
  ["memory", inMemory],
] as const)("on %s", (_name, backend) => {
  test("an offline agent keeps the epic and role it connected with, and removing it ends that", async () => {
    const hub = setup(backend());
    await hub.connect({ name: "atlas-tiles", pid: 1, epic: "atlas", role: "worker" });
    expect(await hub.agents()).toEqual([{ name: "atlas-tiles", online: false, presence: null, epic: "atlas", role: "worker" }]);

    await hub.remove("atlas-tiles");
    expect(await hub.agents()).toEqual([]);
    // The same name, back from an older MCP process that doesn't send an epic.
    await hub.connect({ name: "atlas-tiles", pid: 2 });
    expect(places(await hub.agents())).toEqual({ "atlas-tiles": null });
  });

  test("agents past the first page are listed, online ones too", async () => {
    const hub = setup(backend());
    const names = Array.from({ length: 130 }, (_, index) => `atlas-${index}`);
    for (const name of names) await hub.connect({ name, pid: 1 });
    for (const name of names) await hub.online(name, { pid: 1, epic: "atlas", role: "worker" });

    const agents = await hub.agents();
    expect(agents.map((agent) => agent.name)).toEqual(names);
    expect(agents[120]).toMatchObject({ name: "atlas-120", online: true, epic: "atlas", role: "worker" });
    // Its name is taken, though its presence is on the second page.
    expect((await hub.connect({ name: "atlas-120", pid: 2 })).name).toBe("atlas-120-2");
  });

  test("while an agent is online, its presence decides", async () => {
    const hub = setup(backend());
    await hub.connect({ name: "one", pid: 1, epic: "atlas", role: "worker" });
    await hub.online("one", { pid: 1, epic: "lantern", role: "coordinator" });
    expect(places(await hub.agents())).toEqual({ one: "lantern coordinator" });
    await hub.online("one", { pid: 1 });
    expect(places(await hub.agents())).toEqual({ one: null });
    await hub.offline("one");
    expect(places(await hub.agents())).toEqual({ one: "atlas worker" });
  });

  test("a later connect moves the agent to another epic or to none; an older process changes nothing", async () => {
    const hub = setup(backend());
    await hub.connect({ name: "one", pid: 1, epic: "atlas", role: "worker" });
    await hub.connect({ name: "one", pid: 2 });
    expect(places(await hub.agents())).toEqual({ one: "atlas worker" });
    await hub.connect({ name: "one", pid: 3, epic: "lantern", role: "coordinator" });
    expect(places(await hub.agents())).toEqual({ one: "lantern coordinator" });
    await hub.connect({ name: "one", pid: 4, epic: null, role: null });
    expect(places(await hub.agents())).toEqual({ one: null });
  });

  test("renaming takes the epic along and leaves none on the old name", async () => {
    const hub = setup(backend());
    await hub.connect({ name: "epic-1-coordinator", pid: 1, epic: "epic-1", role: "coordinator" });
    // Its presence can linger for a moment.
    await hub.online("epic-1-coordinator", { pid: 1, epic: "epic-1", role: "coordinator" });
    await hub.connect({ name: "atlas-coordinator", pid: 1, epic: "atlas", role: "coordinator" }, "epic-1-coordinator");
    await hub.offline("epic-1-coordinator");
    expect(places(await hub.agents())).toEqual({ "epic-1-coordinator": null, "atlas-coordinator": "atlas coordinator" });
  });

  test("a name taken over by another live session keeps that session's epic", async () => {
    const hub = setup(backend());
    await hub.connect({ name: "atlas-tiles", pid: 2, epic: "atlas", role: "worker" });
    await hub.online("atlas-tiles", { pid: 2, epic: "atlas", role: "worker" });
    // Process 1 had the name before it lost its connection.
    const { name } = await hub.connect({ name: "atlas-tiles", pid: 1, epic: "atlas", role: "worker" }, "atlas-tiles");
    expect(name).toBe("atlas-tiles-2");
    await hub.offline("atlas-tiles");
    expect(places(await hub.agents())).toEqual({ "atlas-tiles": "atlas worker", "atlas-tiles-2": "atlas worker" });
  });

  test("an agent still joins when its epic can't be saved", async () => {
    const hub = setup(backend());
    const log = spyOn(console, "error").mockImplementation(() => {});
    hub.providers.agents.saveMembership = async () => {
      throw new Error("missing scope");
    };
    expect((await hub.connect({ name: "one", pid: 1, epic: "atlas", role: "worker" })).name).toBe("one");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("one"), "missing scope");
    log.mockRestore();
  });

  test("a message reaches the history with the sender the hub knows, never one the request claims", async () => {
    const hub = setup(backend());
    await hub.connect({ name: "one", pid: 1 });
    await hub.connect({ name: "two", pid: 2 });
    await hub.send({ to: "two", body: " hi ", from: "human" } as SendInput, "one");
    await hub.send({ to: "*", body: "all" });
    expect((await hub.messages()).map(({ from, to, body }) => ({ from, to, body }))).toEqual([
      { from: "one", to: "two", body: "hi" },
      { from: "you", to: "*", body: "all" },
    ]);
  });

  test("unknown recipients, removed senders and wrong keys are refused", async () => {
    const hub = setup(backend());
    await hub.connect({ name: "one", pid: 1 });
    const status = async (...args: Parameters<typeof hub.call>) => (await hub.call(...args)).status;
    expect(await status("POST", "/api/send", { as: "one", body: { to: "nobody", body: "hi" } })).toBe(404);
    expect(await status("GET", "/api/agents", { key: "wrong" })).toBe(401);
    expect(await status("GET", "/api/access", { as: "one" })).toBe(403);
    await hub.remove("one");
    expect(await status("POST", "/api/send", { as: "one", body: { to: "*", body: "hi" } })).toBe(410);
  });

  test("a message the bus refuses is reported, not lost quietly", async () => {
    const hub = setup(backend());
    hub.providers.bus.deliver = async () => {
      throw new Error("no quota");
    };
    const response = await hub.call("POST", "/api/send", { body: { to: "*", body: "hi" } });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "The bus rejected the message: no quota" });
  });

  test("an agent renews its access to presence with the grant it has", async () => {
    const hub = setup(backend());
    const { presence } = await hub.connect({ name: "one", pid: 1 });
    const renew = (body: unknown, as?: string) => hub.call("POST", "/api/token", { as, body });
    const renewed = await renew({ presence }, "one");
    expect(renewed.status).toBe(200);
    expect((await renewed.json()).presence.provider).toBe(presence.provider);
    expect((await renew({}, "one")).status).toBe(400);
    expect((await renew({ presence })).status).toBe(403);
  });
});
