import type { Page } from "@playwright/test";
import { agentLink, bus, expect, menu, open, test } from "./dashboard";

// A link names the agent's role only inside its epic, so "<name>, offline, worker" means it stayed there.
const inEpic = (page: Page, name: string, role: string, status: string) =>
  expect(agentLink(page, name)).toHaveAccessibleName(
    new RegExp(role === "coordinator" ? `^${name}, coordinator · ${status}` : `^${name}, ${status}.*, worker$`),
  );

test("an agent that goes offline stays in its epic, and so does one that comes back", async ({ page }) => {
  await open(page, "epic", "epic/atlas");
  await inEpic(page, "atlas-tiles", "worker", "working");

  await bus.presence(page, "atlas-tiles", "offline");
  await inEpic(page, "atlas-tiles", "worker", "offline");
  await bus.presence(page, "atlas-coordinator", "offline");
  await inEpic(page, "atlas-coordinator", "coordinator", "offline");

  await bus.presence(page, "atlas-tiles", "working");
  await inEpic(page, "atlas-tiles", "worker", "working");
});

test("agents already offline are listed in their epic", async ({ page }) => {
  await open(page, "offline", "epic/atlas");
  await inEpic(page, "atlas-coordinator", "coordinator", "working");
  await inEpic(page, "atlas-search", "worker", "offline");
  await inEpic(page, "atlas-routing", "worker", "offline");

  await page.goto("/?scenario=offline#/");
  const others = page.getByRole("region", { name: "Agents outside epics" });
  await others.getByText("Offline · 2").click();
  await expect(agentLink(page, "notes-main")).toHaveAccessibleName(/^notes-main, offline/);
});

test("removing an offline agent takes it out of its epic", async ({ page }) => {
  await open(page, "offline", "agent/atlas-search");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Confirm remove" }).click();
  await menu(page).getByRole("link", { name: /^atlas, 2 workers/ }).click();
  await expect(agentLink(page, "atlas-search")).toHaveCount(0);
  await inEpic(page, "atlas-routing", "worker", "offline");
});

test("epics where everyone is offline are folded away, but can be found", async ({ page }) => {
  await open(page, "offline");
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "lantern" }) });
  await expect(page.getByRole("heading", { name: "atlas" })).toBeVisible();
  await expect(card).toBeHidden();
  await page.getByRole("region", { name: "Epics" }).getByText("Offline epics · 1").click();
  await expect(card).toBeVisible();

  await page.getByRole("searchbox", { name: "Find an epic or agent" }).fill("lantern");
  await page.getByRole("region", { name: "Search results" }).getByRole("link", { name: "lantern epic" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "lantern" })).toBeVisible();
});

test("an offline epic that waits for you is not finished", async ({ page }) => {
  await open(page, "offline");
  await bus.message(page, { from: "lantern-parser", body: "Which grammar should I use?", intent: "needs_decision", thread: "grammar" });
  await expect(page.getByRole("article")).toHaveCount(2);
  await expect(page.getByText("Offline epics")).toHaveCount(0);
});
