import { expect, spyOn, test } from "bun:test";
import { createHub } from "../../hub/api";
import { HubClient } from "../../lib/hub-client";
import { appwriteAgents } from "./agents";
import { appwriteBus } from "./bus";
import { fakeAppwrite } from "./fake";
import { appwriteOldMachines } from "./legacy";
import { appwriteOwnerCheck } from "./owners";
import { appwritePresence } from "./presence";

const project = { ...fakeAppwrite(), projectId: "project", endpoint: "https://a.example.com/v1", hubEndpoint: "http://a/v1", pushEndpoint: "wss://push", pushProvider: "push" };
const handle = createHub({
  agents: appwriteAgents(project),
  bus: appwriteBus(project),
  presence: appwritePresence(project),
  owners: appwriteOwnerCheck(project),
  oldMachines: appwriteOldMachines,
  key: "k",
  edge: "/edge.ts",
});
const ask = async (method: string, path: string, body?: unknown, as?: string) => {
  const headers = { "x-mime-key": "k", ...(as ? { "x-mime-agent": as } : {}) };
  return (await handle(new Request(`http://hub${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }))).json();
};

// Exactly what hubs and machines exchanged before grants.
const flat = {
  name: "one",
  endpoint: "https://a.example.com/v1",
  projectId: "project",
  pushEndpoint: "wss://push",
  userId: "mm-one",
  sessionId: "session",
  secret: "secret",
  jwt: "jwt",
  pushClientId: "mime-one",
};

test("an older machine or open page still finds its fields in this hub's answers", async () => {
  expect(await ask("POST", "/api/connect", { name: "one", pid: 1 })).toMatchObject(flat);
  expect(await ask("POST", "/api/token", { sessionId: "session" }, "one")).toMatchObject({ jwt: "jwt" });
  expect(await ask("GET", "/api/access")).toMatchObject({ endpoint: flat.endpoint, projectId: "project", pushEndpoint: "wss://push", jwt: "jwt" });
});

test("this machine works with a hub that answers the old way", async () => {
  const asked: unknown[] = [];
  const fetched = spyOn(globalThis, "fetch").mockImplementation((async (url: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return Response.json(url.endsWith("/api/connect") ? flat : { jwt: "fresh" });
  }) as unknown as typeof fetch);
  try {
    const hub = new HubClient({ hub: "http://hub", key: "k" });
    const answer = await hub.connect({ name: "one", pid: 1 });
    // The same grants a new hub would have sent.
    const { name, bus, presence } = await ask("POST", "/api/connect", { name: "one", pid: 1 });
    expect(answer).toEqual({ name, bus, presence });
    expect((await hub.renewPresence(answer.presence)).data).toMatchObject({ sessionId: "session", jwt: "fresh" });
    expect(asked[1]).toMatchObject({ sessionId: "session" });
  } finally {
    fetched.mockRestore();
  }
});
