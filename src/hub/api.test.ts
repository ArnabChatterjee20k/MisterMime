import { expect, spyOn, test } from "bun:test";
import type { AgentStatus, ConnectInput } from "../core/hub";
import type { ConnectResponse } from "../lib/hub-client";
import { createHub } from "./api";
import { fakeAppwrite } from "./fake-appwrite";

function setup() {
  const appwrite = fakeAppwrite();
  const handle = createHub({
    server: appwrite.server,
    endpoint: "https://appwrite.example.com/v1",
    projectId: "project",
    key: "bus-key",
    pushProvider: "push",
    edge: "/edge.ts",
    isOwner: async () => false,
  });
  const request = async <T>(method: string, path: string, { as, body }: { as?: string; body?: unknown } = {}) => {
    const headers = { "x-mime-key": "bus-key", ...(as ? { "x-mime-agent": as } : {}) };
    const response = await handle(new Request(`https://hub.example.com${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }));
    expect(response.status).toBe(200);
    return (await response.json()) as T;
  };
  return {
    ...appwrite,
    // `as` is the name the process had before, if any.
    connect: (input: ConnectInput, as?: string) => request<ConnectResponse>("POST", "/api/connect", { as, body: input }),
    agents: () => request<AgentStatus[]>("GET", "/api/agents"),
    remove: (name: string) => request("DELETE", `/api/agents/${name}`),
  };
}

const places = (agents: AgentStatus[]) => Object.fromEntries(agents.map(({ name, epic, role }) => [name, epic && `${epic} ${role}`]));

test("an offline agent keeps the epic and role it connected with, and removing it ends that", async () => {
  const hub = setup();
  await hub.connect({ name: "atlas-tiles", pid: 1, epic: "atlas", role: "worker" });
  hub.calls.length = 0;
  expect(await hub.agents()).toEqual([{ name: "atlas-tiles", online: false, presence: null, epic: "atlas", role: "worker" }]);
  expect(hub.calls.sort()).toEqual(["presences.list", "users.list"]);

  await hub.remove("atlas-tiles");
  expect(await hub.agents()).toEqual([]);
  // The same name, back from an older MCP process that doesn't send an epic.
  await hub.connect({ name: "atlas-tiles", pid: 2 });
  expect(places(await hub.agents())).toEqual({ "atlas-tiles": null });
});

test("agents past the first page are listed, online ones too", async () => {
  const hub = setup();
  const names = Array.from({ length: 130 }, (_, index) => `atlas-${index}`);
  for (const name of names) await hub.connect({ name, pid: 1 });
  for (const name of names) hub.online(name, { pid: 1, epic: "atlas", role: "worker" });

  const agents = await hub.agents();
  expect(agents.map((agent) => agent.name)).toEqual(names);
  expect(agents[120]).toMatchObject({ name: "atlas-120", online: true, epic: "atlas", role: "worker" });
  // Its name is taken, though its presence is on the second page.
  expect((await hub.connect({ name: "atlas-120", pid: 2 })).name).toBe("atlas-120-2");
});

test("while an agent is online, its presence decides", async () => {
  const hub = setup();
  await hub.connect({ name: "one", pid: 1, epic: "atlas", role: "worker" });
  hub.online("one", { pid: 1, epic: "lantern", role: "coordinator" });
  expect(places(await hub.agents())).toEqual({ one: "lantern coordinator" });
  hub.online("one", { pid: 1 });
  expect(places(await hub.agents())).toEqual({ one: null });
  hub.offline("one");
  expect(places(await hub.agents())).toEqual({ one: "atlas worker" });
});

test("a later connect moves the agent to another epic or to none; an older process changes nothing", async () => {
  const hub = setup();
  await hub.connect({ name: "one", pid: 1, epic: "atlas", role: "worker" });
  await hub.connect({ name: "one", pid: 2 });
  expect(places(await hub.agents())).toEqual({ one: "atlas worker" });
  await hub.connect({ name: "one", pid: 3, epic: "lantern", role: "coordinator" });
  expect(places(await hub.agents())).toEqual({ one: "lantern coordinator" });
  await hub.connect({ name: "one", pid: 4, epic: null, role: null });
  expect(places(await hub.agents())).toEqual({ one: null });
});

test("renaming takes the epic along and leaves none on the old name", async () => {
  const hub = setup();
  await hub.connect({ name: "epic-1-coordinator", pid: 1, epic: "epic-1", role: "coordinator" });
  // Its presence can linger for a moment.
  hub.online("epic-1-coordinator", { pid: 1, epic: "epic-1", role: "coordinator" });
  await hub.connect({ name: "atlas-coordinator", pid: 1, epic: "atlas", role: "coordinator" }, "epic-1-coordinator");
  hub.offline("epic-1-coordinator");
  expect(places(await hub.agents())).toEqual({ "epic-1-coordinator": null, "atlas-coordinator": "atlas coordinator" });
});

test("a name taken over by another live session keeps that session's epic", async () => {
  const hub = setup();
  await hub.connect({ name: "atlas-tiles", pid: 2, epic: "atlas", role: "worker" });
  hub.online("atlas-tiles", { pid: 2, epic: "atlas", role: "worker" });
  // Process 1 had the name before it lost its connection.
  const { name } = await hub.connect({ name: "atlas-tiles", pid: 1, epic: "atlas", role: "worker" }, "atlas-tiles");
  expect(name).toBe("atlas-tiles-2");
  hub.offline("atlas-tiles");
  expect(places(await hub.agents())).toEqual({ "atlas-tiles": "atlas worker", "atlas-tiles-2": "atlas worker" });
});

test("an agent still joins when its epic can't be saved", async () => {
  const hub = setup();
  const log = spyOn(console, "error").mockImplementation(() => {});
  hub.server.users.updatePrefs = async () => {
    throw new Error("missing scope");
  };
  expect((await hub.connect({ name: "one", pid: 1, epic: "atlas", role: "worker" })).name).toBe("one");
  expect(log).toHaveBeenCalledWith(expect.stringContaining("one"), "missing scope");
  log.mockRestore();
});
