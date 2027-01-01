import { expect, test } from "bun:test";
import type { Envelope } from "../core/envelope";
import type { ConnectInput, SendInput } from "../core/hub";
import type { PresenceEntry } from "../core/presence";
import { createHub } from "../hub/api";
import { watchLive } from "../hub/ui/deployed";
import { memoryProviders } from "../providers/memory/memory";
import { createSession, type SessionOptions } from "./session";

// The whole path of a message with nothing outside this process: the hub, sessions as the edge runs them,
// and the dashboard's live connection.
function world() {
  const memory = memoryProviders();
  const handle = createHub({ ...memory.hub, key: "k", edge: "/edge.ts" });
  const ask = async (method: string, path: string, body?: unknown, as?: string | null) => {
    const headers = { "x-mime-key": "k", ...(as ? { "x-mime-agent": as } : {}) };
    const response = await handle(new Request(`http://hub${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }));
    const answer = await response.json();
    if (!response.ok) throw new Error(answer.error);
    return answer;
  };
  const session = (pid: number, options: Partial<SessionOptions> = {}) => {
    const received: string[] = [];
    const hub: SessionOptions["hub"] = {
      agent: null,
      connect: (input: ConnectInput) => ask("POST", "/api/connect", input, hub.agent),
      renewPresence: async (presence) => (await ask("POST", "/api/token", { presence }, hub.agent)).presence,
    };
    const joined = createSession({
      hub,
      bus: memory.machine.busClient,
      presence: memory.machine.presenceClient,
      describe: () => ({ harness: "test", cwd: "/", pid }),
      onMessage: (message) => received.push(message.body),
      onJoined: () => {},
      log: () => {},
      ...options,
    });
    return { ensure: joined.ensure, leave: joined.leave, name: () => joined.name, received, send: (input: SendInput) => ask("POST", "/api/send", input, hub.agent) as Promise<Envelope> };
  };
  const online = async () => ((await ask("GET", "/api/agents")) as { name: string; online: boolean }[]).filter((agent) => agent.online).map((agent) => agent.name);
  return { memory, ask, session, online };
}

test("messages reach the agent they name, and everyone but the sender for *", async () => {
  const { session } = world();
  const [one, two, three] = [session(1), session(2), session(3)];
  await one.ensure("one");
  await two.ensure("two");
  await three.ensure("three");
  await one.send({ to: "two", body: "hi" });
  await one.send({ to: "*", body: "all" });
  expect([one.received, two.received, three.received]).toEqual([[], ["hi", "all"], ["all"]]);
});

test("a second session asking for a taken name gets a suffix; the same one keeps it", async () => {
  const { session, online } = world();
  const [one, two] = [session(1), session(2)];
  expect(await one.ensure("atlas")).toBe("atlas");
  expect(await two.ensure("atlas")).toBe("atlas-2");
  expect(await one.ensure("atlas", true)).toBe("atlas");
  expect(await online()).toEqual(["atlas", "atlas-2"]);
});

test("an agent that was away gets what it missed when it returns", async () => {
  const { session, online } = world();
  const [one, two] = [session(1), session(2)];
  await one.ensure("one");
  await two.ensure("two");
  await two.leave();
  expect(two.name()).toBeNull();
  expect(await online()).toEqual(["one"]);
  await one.send({ to: "two", body: "while you were out" });
  expect(two.received).toEqual([]);
  await two.ensure("two");
  expect(two.received).toEqual(["while you were out"]);
});

test("callers at the same time share one sign-in", async () => {
  const { session } = world();
  const joins: string[] = [];
  const one = session(1, { onJoined: (name) => joins.push(name) });
  await Promise.all([one.ensure("one"), one.ensure("one"), one.ensure("one")]);
  await one.ensure("one");
  expect(joins).toEqual(["one"]);
});

test("when presence fails, the bus connection closes too and the next call tries again", async () => {
  const { memory, session } = world();
  let failures = 1;
  const open = new Set<object>();
  const one = session(1, {
    bus: {
      connect: async (grant, on) => {
        const connection = await memory.machine.busClient.connect(grant, on);
        open.add(connection);
        return { close: async () => void (open.delete(connection), await connection.close()) };
      },
    },
    presence: {
      announce: async (...args) => {
        if (failures-- > 0) throw new Error("no socket");
        return memory.machine.presenceClient.announce(...args);
      },
    },
  });
  await expect(one.ensure("one")).rejects.toThrow("no socket");
  expect(open.size).toBe(0);
  expect(one.name()).toBeNull();
  expect(await one.ensure("one")).toBe("one");
  expect(open.size).toBe(1);
});

test("the dashboard sees agents come and go and every message, until it closes", async () => {
  const { memory, ask, session } = world();
  const seen: string[] = [];
  let opened = () => {};
  const ready = new Promise<void>((resolve) => (opened = resolve));
  const close = watchLive(() => ask("GET", "/api/access"), memory.browser, {
    presence: (entry: PresenceEntry, online) => seen.push(`${entry.name} ${online ? "came" : "left"}`),
    message: (message) => seen.push(message.body),
    open: () => opened(),
    lost: (error) => seen.push(`lost: ${error}`),
  });
  await ready;
  const [one, two] = [session(1), session(2)];
  await one.ensure("one");
  await two.ensure("two");
  await one.send({ to: "two", body: "direct" });
  await two.leave();
  close();
  await one.leave();
  expect(seen).toEqual(["one came", "two came", "direct", "two left"]);
});

test("a break on either side closes both and is reported once", async () => {
  const { ask } = world();
  const closed: string[] = [];
  const lost: unknown[] = [];
  let breakBus = (_error: unknown) => {};
  const watcher = (name: string) => ({ ready: Promise.resolve(), close: () => void closed.push(name) });
  await new Promise<void>((open) =>
    watchLive(
      () => ask("GET", "/api/access"),
      {
        presenceWatcher: { watch: () => watcher("presence") },
        busWatcher: { watch: (_grant, on) => ((breakBus = on.lost), watcher("bus")) },
      },
      { presence: () => {}, message: () => {}, open, lost: (error) => lost.push(error) },
    ),
  );
  breakBus("gone");
  breakBus("again");
  expect(closed.sort()).toEqual(["bus", "presence"]);
  expect(lost).toEqual(["gone"]);
});
