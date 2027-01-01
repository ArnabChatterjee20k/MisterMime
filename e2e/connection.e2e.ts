import type { Page } from "@playwright/test";
import { ANSWER_MS, GRACE_MS, RENEW_MS, SLEPT_MS } from "../src/hub/ui/live";
import { bus, expect, menu, NOW, open, openTimed, test } from "./dashboard";

// The page's timers only move when a test moves them.
test.beforeEach(({ page }) => page.clock.install({ time: NOW }));

const LONGEST_RETRY_MS = 60_000;
const status = (page: Page) => page.getByRole("main").getByRole("status").first();
const retry = (page: Page) => page.locator(".connection").getByRole("button");

async function openLive(page: Page, at = "") {
  await openTimed(page, "epic", at);
  await page.clock.runFor(100);
  expect(await bus.connections(page)).toEqual({ open: 1, tried: 1 });
}

for (const [at, empty] of [
  ["agent/atlas-tiles", "No messages with atlas-tiles yet."],
  ["everyone", "Nothing sent to everyone yet."],
] as const) {
  test(`doesn't call a conversation empty while it loads or after it failed: ${at}`, async ({ page }) => {
    await open(page, "slow", at);
    await expect(page.getByText("Loading messages…")).toBeVisible();
    await expect(page.getByText(empty)).toHaveCount(0);
    await page.clock.runFor(3000);
    await expect(page.getByText("Loading messages…")).toHaveCount(0);

    await openTimed(page, "errors", at);
    await page.clock.runFor(100);
    await expect(page.getByText("The messages couldn't be loaded.")).toBeVisible();
    await expect(page.getByText(empty)).toHaveCount(0);

    await openTimed(page, "empty", at);
    await page.clock.runFor(100);
    await expect(page.getByText(empty)).toBeVisible();
  });
}

// The first read has been answered, and the live connection isn't open yet.
async function openConnecting(page: Page) {
  await openTimed(page, "connecting");
  await page.clock.runFor(1000);
  await expect(page.getByRole("article")).toContainText("atlas-coordinator");
  expect(await bus.connections(page)).toEqual({ open: 0, tried: 1 });
}

test("shows what was sent after the first read and before the connection opened", async ({ page }) => {
  await openConnecting(page);
  await bus.message(page, { from: "atlas-tiles", intent: "needs_decision", body: "May I delete the old tiles?" });
  await bus.presence(page, "atlas-search", "offline");
  await expect(page.getByRole("main")).not.toContainText("May I delete the old tiles?");
  await page.clock.runFor(3000);
  expect(await bus.connections(page)).toEqual({ open: 1, tried: 1 });
  await expect(page.getByRole("region", { name: "Recent activity" })).toContainText("May I delete the old tiles?");
  await expect(page.getByText("All clear", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("article")).toContainText("1 offline");
});

test("treats a failed read after the connection opened like any other", async ({ page }) => {
  await openConnecting(page);
  await bus.message(page, { from: "atlas-tiles", intent: "needs_decision", body: "May I delete the old tiles?" });
  await bus.failing(page, true);
  await page.clock.runFor(3000 + GRACE_MS);
  await expect(status(page)).not.toHaveText("");
  await expect(page.getByText("All clear", { exact: true })).toHaveCount(0);
  await bus.failing(page, false);
  await page.clock.runFor(LONGEST_RETRY_MS);
  await expect(status(page)).toHaveText("");
  await expect(page.getByRole("region", { name: "Recent activity" })).toContainText("May I delete the old tiles?");
});

test("offers a retry when nothing could be loaded, and recovers", async ({ page }) => {
  await openTimed(page, "errors");
  await page.clock.runFor(100);
  await expect(status(page)).toContainText("The hub didn't answer");
  await expect(page.getByText("The agents couldn't be loaded.")).toBeVisible();
  await bus.failing(page, false);
  await retry(page).click();
  await page.clock.runFor(100);
  await expect(page.getByRole("article")).toContainText("atlas-coordinator");
  await expect(status(page)).toHaveText("");
  await expect(retry(page)).toHaveCount(0);
});

test("gives up on a hub that never answers, then recovers by itself", async ({ page }) => {
  await openLive(page);
  await bus.answering(page, false);
  await bus.connected(page, false);
  await page.clock.runFor(ANSWER_MS * 2 + 2000);
  await expect(status(page)).toContainText("Connection lost");
  await bus.answering(page, true);
  await bus.connected(page, true);
  await page.clock.runFor(ANSWER_MS * 2 + LONGEST_RETRY_MS);
  await expect(status(page)).toHaveText("");
});

test("doesn't mention a short interruption, but catches up", async ({ page }) => {
  await openLive(page);
  await bus.connected(page, false);
  await bus.message(page, { from: "atlas-tiles", body: "Sent during the blip" });
  await bus.connected(page, true);
  await expect(status(page)).toHaveText("");
  await page.clock.runFor(GRACE_MS - 1000);
  await expect(status(page)).toHaveText("");
  await expect(page.getByRole("region", { name: "Recent activity" })).toContainText("Sent during the blip");
  await page.clock.runFor(GRACE_MS);
  await expect(status(page)).toHaveText("");
});

test("shows a lost connection, reconnects by itself and catches up", async ({ page }) => {
  await openLive(page);
  await bus.connected(page, false);
  await page.clock.runFor(GRACE_MS);
  await expect(status(page)).toContainText("Connection lost");
  await bus.message(page, { from: "atlas-tiles", body: "Sent while you were away" });
  await bus.presence(page, "atlas-search", "offline");
  await bus.presence(page, "late-main", "working");
  await bus.connected(page, true);
  await page.clock.runFor(LONGEST_RETRY_MS);
  await expect(status(page)).toHaveText("");
  await expect(page.getByRole("region", { name: "Recent activity" })).toContainText("Sent while you were away");
  await expect(menu(page).getByRole("link", { name: /^late-main, / })).toBeVisible();
  // And live again, once.
  await bus.message(page, { from: "atlas-tiles", body: "Live again" });
  await expect(page.getByRole("region", { name: "Recent activity" })).toContainText("Live again");
  expect((await bus.connections(page)).open).toBe(1);
});

test("tries less and less often", async ({ page }) => {
  await openLive(page);
  await bus.connected(page, false);
  await page.clock.runFor(10 * 60_000);
  const { tried } = await bus.connections(page);
  // Delays of 1, 2, 4… up to 60 seconds, each at least half of that.
  expect(tried).toBeGreaterThan(12);
  expect(tried).toBeLessThan(30);
});

test("shows what you send while disconnected, once", async ({ page }) => {
  await openLive(page, "agent/atlas-tiles");
  await bus.connected(page, false);
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Please pause the tiles");
  await page.keyboard.press("Enter");
  await page.clock.runFor(100);
  await expect(page.getByRole("main").getByText("Please pause the tiles")).toHaveCount(1);
  await bus.connected(page, true);
  await page.clock.runFor(LONGEST_RETRY_MS);
  await expect(page.getByRole("main").getByText("Please pause the tiles")).toHaveCount(1);
});

test("follows the browser going offline and online", async ({ page, context }) => {
  await openLive(page);
  await bus.connected(page, false);
  await context.setOffline(true);
  await page.clock.runFor(GRACE_MS);
  await expect(status(page)).toContainText("You're offline");
  await bus.connected(page, true);
  await context.setOffline(false);
  await page.clock.runFor(100);
  await expect(status(page)).toHaveText("");
});

test("reconnects after the computer slept", async ({ page }) => {
  await openLive(page);
  await page.clock.fastForward(SLEPT_MS + 60_000);
  await page.clock.runFor(100);
  expect(await bus.connections(page)).toEqual({ open: 1, tried: 2 });
});

test("renews its access before it ends, also after a reconnect", async ({ page }) => {
  await openLive(page);
  await bus.connected(page, false);
  await bus.connected(page, true);
  await page.clock.runFor(2000);
  expect(await bus.connections(page)).toEqual({ open: 1, tried: 2 });
  await page.clock.runFor(RENEW_MS);
  expect(await bus.connections(page)).toEqual({ open: 1, tried: 3 });
  await page.clock.runFor(RENEW_MS);
  expect(await bus.connections(page)).toEqual({ open: 1, tried: 4 });
  await expect(status(page)).toHaveText("");
});

for (const connected of [true, false]) {
  test(`stops everything on sign out while ${connected ? "connected" : "reconnecting"}`, async ({ page }) => {
    await openLive(page);
    if (!connected) await bus.connected(page, false);
    await menu(page).getByRole("button", { name: /^Sign out/ }).click();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    const { tried } = await bus.connections(page);
    await page.clock.runFor(RENEW_MS * 2);
    expect(await bus.connections(page)).toEqual({ open: 0, tried });
  });
}
