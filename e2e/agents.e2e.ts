import type { Page } from "@playwright/test";
import { agentLink, bus, expect, menu, open, test } from "./dashboard";

const message = (page: Page) => page.getByRole("textbox", { name: "Message", exact: true });

test("sends a message to an agent", async ({ page }) => {
  await open(page, "epic", "agent/atlas-tiles");
  await expect(page.getByRole("heading", { name: "atlas-tiles" })).toBeVisible();

  await message(page).fill("How far are you?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(message(page)).toHaveValue("");
  await expect(page.getByText("How far are you?")).toBeVisible();
  await expect(page.getByText("12:00 · to atlas-tiles")).toBeVisible();

  await bus.message(page, { from: "atlas-tiles", body: "Nearly there." });
  await expect(page.getByText("Nearly there.")).toBeVisible();
});

test("keeps your text when sending fails", async ({ page }) => {
  await open(page, "epic", "agent/atlas-tiles");
  await bus.failing(page, true);
  await message(page).fill("Are you there?");
  await message(page).press("Enter");
  await expect(page.getByText("The hub answered 500")).toBeVisible();
  await expect(message(page)).toHaveValue("Are you there?");
});

test("sends a message to everyone", async ({ page }) => {
  await open(page, "epic");
  await page.getByRole("link", { name: "Message everyone" }).click();
  await expect(page.getByRole("heading", { name: "Everyone" })).toBeVisible();
  await message(page).fill("Please push your work.");
  await message(page).press("Enter");
  await expect(page.getByText("12:00 · to everyone")).toBeVisible();
});

test("answers a decision", async ({ page }) => {
  await open(page, "needs");
  await expect(page.getByRole("link", { name: "3 things need you" })).toBeVisible();
  await page.getByRole("region", { name: "Needs you" }).getByRole("link", { name: "atlas-coordinator" }).click();
  await page.getByRole("button", { name: "Approve" }).click();

  await expect(page.getByText("Approved.")).toBeVisible();
  await expect(page.getByText("Answered")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "2 things need you" })).toBeVisible();
});

test("finds an agent or an epic by name", async ({ page }) => {
  await open(page, "epics");
  const search = page.getByRole("searchbox", { name: "Find an epic or agent" });
  const results = page.getByRole("region", { name: "Search results" });
  await search.fill("webhook");
  await expect(results.getByRole("link")).toHaveCount(1);
  await results.getByRole("link", { name: /^harbor-webhooks, / }).click();
  await expect(page.getByRole("heading", { level: 1, name: "harbor-webhooks" })).toBeVisible();
  await expect(results).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+k");
  await expect(search).toBeFocused();
  await search.fill("lantern");
  await search.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "lantern", exact: true })).toBeVisible();

  await search.fill("nobody-has-this");
  await expect(results).toContainText("No epic or agent has");
  await search.press("Escape");
  await expect(results).toHaveCount(0);
});

test("removes an agent, after asking once more", async ({ page }) => {
  await open(page, "epic", "agent/atlas-tiles");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Confirm remove" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await menu(page).getByRole("link", { name: /^atlas, 2 workers/ }).click();
  await expect(agentLink(page, "atlas-search")).toBeVisible();
  await expect(agentLink(page, "atlas-tiles")).toHaveCount(0);
});

test("reads long messages and code", async ({ page }) => {
  await open(page, "long", "agent/atlas-tiles");
  await expect(page.getByText("export async function loadTiles")).toBeVisible();
});

test("opens a long conversation at its newest message", async ({ page }) => {
  await open(page, "history", "agent/atlas-tiles");
  await expect(page.getByText("Update 400: step 400 is finished.")).toBeInViewport();
});

test("copies the setup command", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, "epic");
  await page.getByText("Connect an agent").click();
  for (const [system, command] of [
    ["Mac / Linux", "./install.sh"],
    ["Windows", ".\\install.bat"],
  ]) {
    await page.getByRole("button", { name: `Copy setup command for ${system}` }).click();
    await expect(page.getByRole("button", { name: "Copied setup command" })).toBeVisible();
    // The label can still be the previous copy's, so wait for the clipboard itself.
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${command} ${baseURL} fake-key-not-real`);
  }
});
