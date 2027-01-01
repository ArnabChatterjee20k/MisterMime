import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { GRACE_MS } from "../src/hub/ui/live";
import { expect, menu, NOW, open, openTimed, test } from "./dashboard";

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

// WCAG 2.1 A and AA, axe's own advice (landmarks, headings), and the 24px target size of WCAG 2.2.
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"];

const check = async (page: Page, state: string) => {
  await page.evaluate(() => document.fonts.ready);
  const { violations } = await new AxeBuilder({ page })
    .options({ rules: { "target-size": { enabled: true } } })
    .withTags([...TAGS, "wcag22aa"])
    .analyze();
  const found = violations.flatMap(({ id, nodes }) => nodes.map((node) => `${id}: ${node.target.join(" ")} ${node.any[0]?.message ?? node.failureSummary}`));
  expect.soft(found, state).toEqual([]);
  expect.soft(await page.getByRole("heading", { level: 1 }).count(), `${state}: one h1`).toBe(1);
};

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use({ viewport, contextOptions: { reducedMotion: "reduce" } });

    test("signing in passes axe", async ({ page }) => {
      await open(page, "signed-out");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await check(page, "empty form");
      await page.getByLabel("Email").fill("owner@example.com");
      await page.getByLabel("Password").fill("wrong");
      await check(page, "filled form");
      await open(page, "not-owner");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await check(page, "not an owner");
    });

    test("the overview, search and menu pass axe", async ({ page }) => {
      await open(page, "epics");
      await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
      await check(page, "overview");
      await page.getByRole("searchbox").fill("a");
      await expect(page.getByRole("region", { name: "Search results" })).toBeVisible();
      await check(page, "search results");
      await page.getByRole("searchbox").fill("nothing like this");
      await check(page, "no search results");
      await page.getByRole("searchbox").fill("");
      if (size !== "phone") return;
      await page.getByRole("button", { name: "Open menu" }).click();
      await menu(page).getByText("Connect an agent").click();
      await check(page, "menu");
    });

    test("an empty hub and failed loading pass axe", async ({ page }) => {
      await open(page, "empty");
      await expect(page.getByRole("heading", { level: 1, name: "No agents yet" })).toBeVisible();
      await check(page, "empty");
      await open(page, "errors");
      await expect(page.getByText("The agents couldn't be loaded.")).toBeVisible();
      await check(page, "errors");
      await open(page, "errors", "agent/atlas-tiles");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await check(page, "errors in a conversation");
    });

    test("an epic and Needs you pass axe", async ({ page }) => {
      await open(page, "needs", "epic/atlas");
      await expect(page.getByRole("heading", { level: 1, name: "atlas" })).toBeVisible();
      await check(page, "epic");
      await open(page, "old-needs");
      await page.getByText(/^Older/).click();
      await check(page, "Older open");
      await page.getByRole("button", { name: "Dismiss", exact: true }).first().click();
      await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
      await check(page, "Undo");
      await open(page, "offline");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await check(page, "everyone offline");
    });

    test("conversations pass axe", async ({ page }) => {
      await open(page, "needs", "agent/atlas-coordinator");
      await expect(page.getByRole("button", { name: "Approve" }).first()).toBeVisible();
      await check(page, "decision");
      await open(page, "long", "agent/atlas-tiles");
      await expect(page.getByRole("article").first()).toBeVisible();
      await check(page, "long messages");
      await open(page, "progress", "agent/atlas-tiles");
      await expect(page.getByRole("article").first()).toBeVisible();
      await check(page, "progress updates");
      await open(page, "epic", "everyone");
      await expect(page.getByRole("heading", { level: 1, name: "Everyone" })).toBeVisible();
      await check(page, "everyone");
    });

    test("the connection warning passes axe", async ({ page }) => {
      await page.clock.install({ time: NOW });
      await openTimed(page, "disconnected");
      await page.clock.runFor(GRACE_MS + 1000);
      await expect(page.getByText(/^Connection lost/)).toBeVisible();
      await check(page, "connection lost");
    });
  });
}
