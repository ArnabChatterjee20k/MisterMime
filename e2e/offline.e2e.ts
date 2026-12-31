import type { Page } from "@playwright/test";
import { agentRow, bus, expect, open, test } from "./dashboard";

// A row names the agent's role only inside its epic, so "<name>, worker, offline" means it stayed there.
const inEpic = (page: Page, name: string, role: string, status: string) =>
  expect(agentRow(page, name)).toHaveAccessibleName(new RegExp(`^${name}, ${role}, ${status}`));

test("an agent that goes offline stays in its epic, and so does one that comes back", async ({ page }) => {
  await open(page, "epic");
  await inEpic(page, "atlas-tiles", "worker", "working");

  await bus.presence(page, "atlas-tiles", "offline");
  await inEpic(page, "atlas-tiles", "worker", "offline");
  await bus.presence(page, "atlas-coordinator", "offline");
  await inEpic(page, "atlas-coordinator", "coordinator", "offline");

  await bus.presence(page, "atlas-tiles", "working");
  await inEpic(page, "atlas-tiles", "worker", "working");
});

test("agents already offline are listed in their epic", async ({ page }) => {
  await open(page, "offline");
  await inEpic(page, "atlas-coordinator", "coordinator", "working");
  await inEpic(page, "atlas-search", "worker", "offline");
  await inEpic(page, "atlas-routing", "worker", "offline");
  await expect(agentRow(page, "notes-main")).toHaveAccessibleName(/^notes-main, offline/);
});

test("removing an offline agent takes it out of its epic", async ({ page }) => {
  await open(page, "offline");
  await agentRow(page, "atlas-search").click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Confirm remove" }).click();
  await expect(agentRow(page, "atlas-search")).toHaveCount(0);
  await inEpic(page, "atlas-routing", "worker", "offline");
});
