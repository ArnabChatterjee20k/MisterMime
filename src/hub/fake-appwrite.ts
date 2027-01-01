import { AppwriteException } from "node-appwrite";
import type { AppwriteServer } from "../lib/appwrite";
import type { PresenceMeta } from "../core/presence";

type FakeUser = { $id: string; $createdAt: string; name: string; labels: string[]; prefs: Record<string, unknown> };

type FakeMessage = { $id: string; $createdAt: string; topics: string[]; users: string[]; data: object };

// The part of Appwrite that agents, presence and messages need, in memory, for unit tests. As in Appwrite,
// updating labels or preferences replaces all of them, and a missing user is a 404. Lists come in pages
// of 25 unless `limit` says otherwise, and `cursorAfter` starts after the item it names; other queries are
// ignored, so messages always come newest first, the order the hub asks for. `calls` lists the requests made.
export function fakeAppwrite() {
  const users = new Map<string, FakeUser>();
  const presences = new Map<string, { $id: string; userId: string; status: string; metadata: Partial<PresenceMeta>; $updatedAt: string }>();
  const messages: FakeMessage[] = [];
  const calls: string[] = [];
  const at = "2030-01-15T12:00:00.000Z";
  const find = (userId: string) => {
    const user = users.get(userId);
    if (!user) throw new AppwriteException("User not found", 404);
    return user;
  };
  const called = <A extends unknown[], T>(name: string, answer: (...args: A) => T) => async (...args: A) => {
    calls.push(name);
    return structuredClone(answer(...args));
  };
  const page = <T extends { $id: string }>(items: T[], queries: string[] = []) => {
    const parsed = queries.map((query) => JSON.parse(query) as { method: string; values?: unknown[] });
    const value = (method: string) => parsed.find((query) => query.method === method)?.values?.[0];
    const cursor = value("cursorAfter");
    const start = cursor === undefined ? 0 : items.findIndex((item) => item.$id === cursor) + 1;
    if (cursor !== undefined && start === 0) {
      throw new AppwriteException(`Cursor "${cursor}" not found`, 400, "general_cursor_not_found");
    }
    return items.slice(start, start + Number(value("limit") ?? 25));
  };
  const server = {
    users: {
      get: called("users.get", ({ userId }: { userId: string }) => find(userId)),
      create: called("users.create", ({ userId, name }: { userId: string; name: string }) => {
        const user = { $id: userId, $createdAt: at, name, labels: [], prefs: {} };
        users.set(userId, user);
        return user;
      }),
      list: called("users.list", ({ queries }: { queries?: string[] }) => ({ total: users.size, users: page([...users.values()], queries) })),
      delete: called("users.delete", ({ userId }: { userId: string }) => {
        find(userId);
        users.delete(userId);
      }),
      updateLabels: called("users.updateLabels", ({ userId, labels }: { userId: string; labels: string[] }) => {
        find(userId).labels = labels;
      }),
      getPrefs: called("users.getPrefs", ({ userId }: { userId: string }) => find(userId).prefs),
      updatePrefs: called("users.updatePrefs", ({ userId, prefs }: { userId: string; prefs: Record<string, unknown> }) => {
        find(userId).prefs = prefs;
      }),
      createTarget: called("users.createTarget", () => {}),
      deleteSessions: called("users.deleteSessions", () => {}),
      createSession: called("users.createSession", () => ({ $id: "session", secret: "secret" })),
      createJWT: called("users.createJWT", () => ({ jwt: "jwt" })),
    },
    messaging: {
      createSubscriber: called("messaging.createSubscriber", () => {}),
      createPush: called("messaging.createPush", ({ topics = [], users = [], data = {} }: Partial<FakeMessage>) => {
        const message = { $id: `message-${messages.length}`, $createdAt: at, topics, users, data };
        messages.unshift(message);
        return message;
      }),
      listMessages: called("messaging.listMessages", ({ queries }: { queries?: string[] }) => ({
        total: messages.length,
        messages: page(messages, queries),
      })),
    },
    presences: {
      list: called("presences.list", ({ queries }: { queries?: string[] }) => ({ total: presences.size, presences: page([...presences.values()], queries) })),
    },
  };
  return {
    server: server as unknown as AppwriteServer,
    users,
    calls,
    online: (name: string, metadata: Partial<PresenceMeta>) =>
      void presences.set(name, { $id: `mm-${name}`, userId: `mm-${name}`, status: "online", metadata, $updatedAt: at }),
    offline: (name: string) => void presences.delete(name),
  };
}
