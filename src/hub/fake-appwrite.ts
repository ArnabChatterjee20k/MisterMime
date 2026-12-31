import { AppwriteException } from "node-appwrite";
import type { AppwriteServer } from "../lib/appwrite";
import type { PresenceMeta } from "../lib/presence";

type FakeUser = { $id: string; $createdAt: string; name: string; labels: string[]; prefs: Record<string, unknown> };

// The part of Appwrite that agents and presence need, in memory, for unit tests. As in Appwrite,
// updating labels or preferences replaces all of them, and a missing user is a 404. `calls` lists the
// requests made.
export function fakeAppwrite() {
  const users = new Map<string, FakeUser>();
  const presences = new Map<string, { userId: string; status: string; metadata: Partial<PresenceMeta>; $updatedAt: string }>();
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
  const server = {
    users: {
      get: called("users.get", ({ userId }: { userId: string }) => find(userId)),
      create: called("users.create", ({ userId, name }: { userId: string; name: string }) => {
        const user = { $id: userId, $createdAt: at, name, labels: [], prefs: {} };
        users.set(userId, user);
        return user;
      }),
      list: called("users.list", () => ({ total: users.size, users: [...users.values()] })),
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
    messaging: { createSubscriber: called("messaging.createSubscriber", () => {}) },
    presences: { list: called("presences.list", () => ({ presences: [...presences.values()] })) },
  };
  return {
    server: server as unknown as AppwriteServer,
    users,
    calls,
    online: (name: string, metadata: Partial<PresenceMeta>) =>
      void presences.set(name, { userId: `mm-${name}`, status: "online", metadata, $updatedAt: at }),
    offline: (name: string) => void presences.delete(name),
  };
}
