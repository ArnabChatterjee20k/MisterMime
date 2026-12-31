import type { Page } from "@playwright/test";
import { agentLink, expect, menu, open, test } from "./dashboard";

const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const PHONE = { width: 390, height: 844 };

test("goes from the overview to an epic, to an agent, and back", async ({ page }) => {
  await open(page, "epics");
  await page.getByRole("article").getByRole("link", { name: "atlas" }).click();
  await expect(title(page, "atlas")).toBeVisible();
  await expect(page.getByRole("region", { name: "Coordinator" })).toContainText("atlas-coordinator");
  await expect(page.getByRole("region", { name: "Messages" })).toBeVisible();

  await agentLink(page, "atlas-tiles").click();
  await expect(title(page, "atlas-tiles")).toBeVisible();
  await expect(page).toHaveTitle("atlas-tiles · MisterMime");

  await page.goBack();
  await expect(title(page, "atlas")).toBeVisible();
  await page.goBack();
  await expect(title(page, "Overview")).toBeVisible();
  await page.goForward();
  await expect(title(page, "atlas")).toBeVisible();
});

test("a reload keeps the view and the scenario", async ({ page }) => {
  await open(page, "epics");
  await menu(page).getByRole("link", { name: /^harbor, / }).click();
  await expect(title(page, "harbor")).toBeVisible();
  await page.reload();
  await expect(title(page, "harbor")).toBeVisible();
  await expect(page).toHaveURL(/\/\?scenario=epics#\/epic\/harbor$/);
});

test("the sidebar lists epics, and only the agents outside them", async ({ page }) => {
  await open(page, "epics");
  await expect(menu(page).getByRole("link", { name: /^harbor, 28 workers, 1 thing needs you$/ })).toBeVisible();
  await expect(menu(page).getByRole("link", { name: /^harbor-/ })).toHaveCount(0);
  await expect(menu(page).getByRole("link", { name: /^notes-main, / })).toBeVisible();
  await expect(menu(page).getByRole("link", { name: /^sandbox-main, / })).toBeHidden();
  await menu(page).getByText("Offline · 1").click();
  await menu(page).getByRole("link", { name: /^sandbox-main, / }).click();
  await expect(title(page, "sandbox-main")).toBeVisible();
});

test("a large epic starts short and shows every worker on request", async ({ page }) => {
  await open(page, "epics", "epic/harbor");
  const workers = page.getByRole("region", { name: "Workers" }).getByRole("link");
  await expect(workers).toHaveCount(8);
  await page.getByRole("button", { name: "Show all 28 workers" }).click();
  await expect(workers).toHaveCount(28);
});

test("an agent leads back to its epic", async ({ page }) => {
  await open(page, "epic", "agent/atlas-tiles");
  await page.getByRole("link", { name: "Epic: atlas" }).click();
  await expect(title(page, "atlas")).toBeVisible();
});

test("an epic that doesn't exist says so", async ({ page }) => {
  await open(page, "epic", "epic/gone");
  await expect(page.getByText("No agent belongs to this epic now.")).toBeVisible();
  await page.getByRole("link", { name: "See the epics there are" }).click();
  await expect(title(page, "Overview")).toBeVisible();
});

test("the count of what needs you leads to the list", async ({ page }) => {
  await open(page, "needs", "agent/atlas-tiles");
  await page.getByRole("link", { name: "3 things need you" }).click();
  await expect(page.getByRole("region", { name: "Needs you" })).toBeInViewport();
});

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("the content comes first and the menu opens over it", async ({ page }) => {
    await open(page, "epics");
    await expect(page.getByRole("region", { name: "Needs you" })).toBeInViewport();
    await expect(menu(page)).toBeHidden();

    const button = page.getByRole("button", { name: "Open menu" });
    await button.click();
    await expect(page.getByRole("button", { name: "Close menu" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toBeHidden();
    await expect(button).toBeFocused();

    await button.click();
    await menu(page).getByRole("link", { name: /^harbor, / }).click();
    await expect(title(page, "harbor")).toBeVisible();
    await expect(menu(page)).toBeHidden();
  });

  test("finds and messages an agent", async ({ page }) => {
    await open(page, "epics");
    await page.getByRole("searchbox", { name: "Find an epic or agent" }).fill("webhook");
    await page.getByRole("link", { name: /^harbor-webhooks, / }).click();
    await page.getByRole("textbox", { name: "Message", exact: true }).fill("Hello");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("12:00 · to harbor-webhooks")).toBeInViewport();
  });

  for (const [scenario, at] of [["epics", ""], ["epics", "epic/harbor"], ["needs", ""], ["long", "epic/atlas"], ["long", "agent/a-very-long-agent-name-32-letters"]] as const) {
    test(`nothing is wider than the screen: ${scenario} ${at}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await open(page, scenario, at);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText("Loading agents…")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    });
  }
});
