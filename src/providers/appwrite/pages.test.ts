import { expect, test } from "bun:test";
import { AppwriteException, Query } from "node-appwrite";
import { fakeAppwrite } from "./fake";
import { appwriteAgents } from "./agents";
import { listAll, PAGE_SIZE } from "./pages";
import { appwritePresence } from "./presence";
import type { AppwriteServer } from "./server";

const items = (count: number, from = 0) => Array.from({ length: count }, (_, index) => ({ $id: `item-${from + index}` }));
const listPresence = (server: AppwriteServer) => appwritePresence({ server, endpoint: "", projectId: "" }).list();
const names = (count: number) => Array.from({ length: count }, (_, index) => `atlas-${index}`);

test("lists every agent, over as many pages as it takes", async () => {
  const { server, calls } = fakeAppwrite();
  for (const name of names(PAGE_SIZE * 2 + 5)) await appwriteAgents({ server }).signIn(name);
  calls.length = 0;

  expect((await appwriteAgents({ server }).list()).map((agent) => agent.name)).toEqual(names(PAGE_SIZE * 2 + 5));
  expect(calls).toEqual(["users.list", "users.list", "users.list"]);
});

test("reads every presence", async () => {
  const { server, online, calls } = fakeAppwrite();
  for (const name of names(PAGE_SIZE + 30)) online(name, {});

  expect([...(await listPresence(server)).keys()]).toEqual(names(PAGE_SIZE + 30));
  expect(calls).toEqual(["presences.list", "presences.list"]);
});

test("a full last page takes one more request, which comes back empty", async () => {
  const { server, online, calls } = fakeAppwrite();
  for (const name of names(PAGE_SIZE)) online(name, {});

  expect((await listPresence(server)).size).toBe(PAGE_SIZE);
  expect(calls).toHaveLength(2);
});

test("stops when pages repeat, as from a server that ignores the cursor", async () => {
  let requests = 0;
  const found = await listAll(async () => {
    requests++;
    return items(PAGE_SIZE);
  });
  expect(found).toHaveLength(PAGE_SIZE);
  expect(requests).toBe(2);
});

test("starts over when the cursor's item is gone before the next page", async () => {
  const { server, online, offline } = fakeAppwrite();
  for (const name of names(PAGE_SIZE + 30)) online(name, {});
  const list = server.presences.list.bind(server.presences);
  let requests = 0;
  server.presences.list = (async (params: { queries: string[] }) => {
    // The last agent of the first page exits before the second is asked for.
    if (++requests === 2) offline(`atlas-${PAGE_SIZE - 1}`);
    return list(params);
  }) as typeof server.presences.list;

  expect((await listPresence(server)).size).toBe(PAGE_SIZE + 29);
  expect(requests).toBe(4);
});

test("gives up when the cursor keeps disappearing, and passes other errors on at once", async () => {
  const failing = (error: Error) => {
    const seen = { requests: 0 };
    const page = async (queries: string[]) => {
      seen.requests++;
      if (queries.some((query) => query === Query.cursorAfter(`item-${PAGE_SIZE - 1}`))) throw error;
      return items(PAGE_SIZE);
    };
    return { seen, page };
  };
  const gone = failing(new AppwriteException("gone", 400, "general_cursor_not_found"));
  await expect(listAll(gone.page)).rejects.toThrow("gone");
  expect(gone.seen.requests).toBe(6);

  const down = failing(new AppwriteException("down", 500));
  await expect(listAll(down.page)).rejects.toThrow("down");
  expect(down.seen.requests).toBe(2);
});
