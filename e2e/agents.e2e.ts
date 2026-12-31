import type { Page } from "@playwright/test";
import { agentRow, bus, expect, open, test } from "./dashboard";

const message = (page: Page) => page.getByRole("textbox", { name: "Message", exact: true });

test("sends a message to an agent", async ({ page }) => {
  await open(page, "epic");
  await agentRow(page, "atlas-tiles").click();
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
  await open(page, "epic");
  await agentRow(page, "atlas-tiles").click();
  await bus.failing(page, true);
  await message(page).fill("Are you there?");
  await message(page).press("Enter");
  await expect(page.getByText("The hub answered 500")).toBeVisible();
  await expect(message(page)).toHaveValue("Are you there?");
});

test("sends a message to everyone", async ({ page }) => {
  await open(page, "epic");
  await page.getByRole("button", { name: "Message everyone" }).click();
  await expect(page.getByRole("heading", { name: "Everyone" })).toBeVisible();
  await message(page).fill("Please push your work.");
  await message(page).press("Enter");
  await expect(page.getByText("12:00 · to everyone")).toBeVisible();
});

test("answers a decision", async ({ page }) => {
  await open(page, "needs");
  await expect(page.getByRole("button", { name: "3 things need you" })).toBeVisible();
  await agentRow(page, "atlas-coordinator").click();
  await page.getByRole("button", { name: "Approve" }).click();

  await expect(page.getByText("Approved.")).toBeVisible();
  await expect(page.getByText("Answered")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "2 things need you" })).toBeVisible();
});

test("finds an agent by name", async ({ page }) => {
  await open(page, "epics");
  await expect(agentRow(page, "atlas-tiles")).toBeVisible();
  await page.getByRole("searchbox", { name: "Jump to an agent" }).fill("webhook");
  await expect(agentRow(page, "harbor-webhooks")).toBeVisible();
  await expect(agentRow(page, "atlas-tiles")).toHaveCount(0);
});

test("removes an agent, after asking once more", async ({ page }) => {
  await open(page, "epic");
  await agentRow(page, "atlas-tiles").click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(agentRow(page, "atlas-tiles")).toBeVisible();
  await page.getByRole("button", { name: "Confirm remove" }).click();
  await expect(agentRow(page, "atlas-tiles")).toHaveCount(0);
  await expect(agentRow(page, "atlas-search")).toBeVisible();
});

test("reads long messages and code", async ({ page }) => {
  await open(page, "long");
  await agentRow(page, "atlas-tiles").click();
  await expect(page.getByText("export async function loadTiles")).toBeVisible();
});

test("opens a long conversation at its newest message", async ({ page }) => {
  await open(page, "history");
  await agentRow(page, "atlas-tiles").click();
  await expect(page.getByText("Update 400: step 400 is finished.")).toBeInViewport();
});

test("copies the setup command", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, "epic");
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
