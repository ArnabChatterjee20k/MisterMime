import { expect, test } from "bun:test";
import { fakeAppwrite } from "../hub/fake-appwrite";
import { createCredentials, listAgents, saveMembership } from "./agents";
import { toMembership } from "../core/membership";

const NONE = { epic: null, role: null };

test("saving an epic keeps the user's other preferences and labels", async () => {
  const { server, users } = fakeAppwrite();
  await createCredentials(server, "atlas-tiles", "push");
  const user = users.get("mm-atlas-tiles")!;
  user.prefs = { theme: "dark" };

  await saveMembership(server, "atlas-tiles", { epic: "atlas", role: "worker" });
  expect(user.prefs).toEqual({ theme: "dark", mimeEpic: "atlas", mimeRole: "worker" });

  await saveMembership(server, "atlas-tiles", { epic: "lantern", role: null });
  expect(user.prefs).toEqual({ theme: "dark", mimeEpic: "lantern" });

  await saveMembership(server, "atlas-tiles", NONE);
  expect(user.prefs).toEqual({ theme: "dark" });
  expect(user.labels).toEqual(["mistermime", "agent"]);
});

test("an unchanged epic is not written again", async () => {
  const { server, calls } = fakeAppwrite();
  await createCredentials(server, "atlas-tiles", "push");
  await saveMembership(server, "atlas-tiles", NONE);
  expect(calls).not.toContain("users.updatePrefs");

  await saveMembership(server, "atlas-tiles", { epic: "atlas", role: "worker" });
  await saveMembership(server, "atlas-tiles", { epic: "atlas", role: "worker" });
  expect(calls.filter((call) => call === "users.updatePrefs")).toHaveLength(1);
});

test("listing agents reads their epics in one request, and nothing stored means no epic", async () => {
  const { server, calls } = fakeAppwrite();
  await createCredentials(server, "atlas-tiles", "push");
  await createCredentials(server, "notes-main", "push");
  await saveMembership(server, "atlas-tiles", { epic: "atlas", role: "worker" });
  calls.length = 0;

  expect((await listAgents(server)).map(({ name, membership }) => ({ name, ...membership }))).toEqual([
    { name: "atlas-tiles", epic: "atlas", role: "worker" },
    { name: "notes-main", ...NONE },
  ]);
  expect(calls).toEqual(["users.list"]);
});

test("malformed epics and roles are dropped", () => {
  expect(toMembership({})).toEqual(NONE);
  expect(toMembership({ epic: 7, role: "worker" })).toEqual(NONE);
  expect(toMembership({ epic: "", role: "worker" })).toEqual(NONE);
  expect(toMembership({ epic: "atlas", role: "boss" })).toEqual({ epic: "atlas", role: null });
});
