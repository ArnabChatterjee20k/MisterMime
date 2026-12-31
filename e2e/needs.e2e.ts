import type { Page } from "@playwright/test";
import { bus, expect, open, test } from "./dashboard";

const queue = (page: Page) => page.getByRole("region", { name: "Needs you" });
const item = (page: Page, text: string) => queue(page).getByRole("listitem").filter({ hasText: text });
const button = (page: Page, text: string, name: string) => item(page, text).getByRole("button", { name });
const reply = (page: Page, text: string) => item(page, text).getByRole("textbox", { name: /^Reply to / });

const ask = (page: Page, body: string, more: Partial<Parameters<typeof bus.message>[1]> = {}) =>
  bus.message(page, { from: "atlas-tiles", body, intent: "ask", thread: "colors", ...more });

test("approves a decision in place", async ({ page }) => {
  await open(page, "needs");
  await expect(queue(page).getByRole("listitem")).toHaveCount(3);
  await button(page, "I recommend memory", "Approve").click();
  await expect(queue(page).getByRole("listitem")).toHaveCount(2);
  await expect(item(page, "I recommend memory")).toHaveCount(0);

  await page.goto("/?scenario=needs#/agent/atlas-coordinator");
  await expect(page.getByRole("main").getByText("Approved.")).toBeVisible();
});

test("denies a decision, with the note that was written", async ({ page }) => {
  await open(page, "epic");
  await ask(page, "May I use red?", { intent: "needs_decision" });
  await reply(page, "May I use red?").fill("Blue reads better.");
  await button(page, "May I use red?", "Deny").click();
  await expect(queue(page)).toContainText("All clear");
  await expect(page.getByRole("region", { name: "Recent activity" })).toContainText("Denied. Blue reads better.");
});

test("replies to a question and a blocker, on a thread of their own", async ({ page }) => {
  await open(page, "epic");
  await ask(page, "Which color?");
  await ask(page, "I can't read the palette.", { intent: "blocked", thread: "palette" });
  await expect(button(page, "Which color?", "Approve")).toHaveCount(0);
  await expect(button(page, "I can't read the palette.", "Approve")).toHaveCount(0);

  await reply(page, "Which color?").fill("Blue");
  await button(page, "Which color?", "Send reply").click();
  await expect(item(page, "Which color?")).toHaveCount(0);

  await reply(page, "I can't read the palette.").fill("Try again now.");
  await reply(page, "I can't read the palette.").press("Enter");
  await expect(queue(page)).toContainText("All clear");
});

test("a failed send keeps the item and the draft, and says why", async ({ page }) => {
  await open(page, "epic");
  await ask(page, "Which color?");
  await bus.failing(page, true);
  await reply(page, "Which color?").fill("Blue");
  await reply(page, "Which color?").press("Enter");
  await expect(item(page, "Which color?").getByRole("alert")).toHaveText("Not sent: The hub answered 500");
  await expect(reply(page, "Which color?")).toHaveValue("Blue");
  await expect(reply(page, "Which color?")).toBeFocused();

  await bus.failing(page, false);
  await reply(page, "Which color?").press("Enter");
  await expect(queue(page)).toContainText("All clear");
});

test("an answer that hasn't come back yet shows as sent and can't be sent twice", async ({ page }) => {
  await open(page, "epic");
  await ask(page, "May I use red?", { intent: "needs_decision" });
  await bus.connected(page, false);
  await button(page, "May I use red?", "Approve").dblclick();
  await expect(item(page, "May I use red?").getByRole("status")).toHaveText("Sent: “Approved.” Waiting for the hub to confirm.");
  await expect(item(page, "May I use red?").getByRole("button")).toHaveCount(0);

  // Still so after looking elsewhere.
  await page.evaluate(() => (location.hash = "#/everyone"));
  await expect(queue(page)).toHaveCount(0);
  await page.evaluate(() => (location.hash = "#/"));
  await expect(item(page, "May I use red?").getByRole("status")).toContainText("Sent");
});

test("a draft survives changing the view", async ({ page }) => {
  await open(page, "epic");
  await ask(page, "Which color?");
  await reply(page, "Which color?").fill("Blue, I th");
  await page.evaluate(() => (location.hash = "#/epic/atlas"));
  await expect(page.getByRole("heading", { level: 1, name: "atlas" })).toBeVisible();
  await expect(reply(page, "Which color?")).toHaveValue("Blue, I th");
});

test("an answer clears only its own item, and quotes it", async ({ page }) => {
  await open(page, "epic");
  await ask(page, "May I use red?", { intent: "needs_decision" });
  await ask(page, "May I rename the layer?", { intent: "needs_decision" });
  await button(page, "May I use red?", "Approve").click();
  await expect(item(page, "May I use red?")).toHaveCount(0);
  await expect(item(page, "May I rename the layer?")).toBeVisible();
  await expect(page.getByRole("region", { name: "Recent activity" })).toContainText("> May I use red? Approved.");
});

test("works with the keyboard alone, and focus moves to the next item", async ({ page }) => {
  await open(page, "epic", "epic/atlas");
  await ask(page, "Which color?");
  await ask(page, "May I use red?", { intent: "needs_decision", thread: "direct" });

  await reply(page, "May I use red?").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(button(page, "May I use red?", "Approve")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(item(page, "May I use red?")).toHaveCount(0);
  await expect(item(page, "Which color?")).toBeFocused();

  // Past the sender's and the epic's links.
  for (let step = 0; step < 3; step++) await page.keyboard.press("Tab");
  await expect(reply(page, "Which color?")).toBeFocused();
  await page.keyboard.type("Blue");
  await page.keyboard.press("Enter");
  // The epic's page has no queue any more.
  await expect(queue(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "atlas" })).toBeFocused();
});

test("after the last answer on the overview, focus goes to the queue's heading", async ({ page }) => {
  await open(page, "epic");
  await ask(page, "Which color?");
  await reply(page, "Which color?").fill("Blue");
  await reply(page, "Which color?").press("Enter");
  await expect(page.getByRole("heading", { name: "Needs you" })).toBeFocused();
});

for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test(`a long text leaves the next item in sight, and opens in place on a ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page, "epic");
    await ask(page, "Which color?");
    const long = Array.from({ length: 80 }, (_, line) => `Line ${line + 1} of the tile report.`).join("\n");
    await ask(page, long, { thread: "report" });
    await expect(item(page, "Which color?")).toBeInViewport();

    const report = item(page, "Line 1 of the tile report.");
    await report.getByRole("button", { name: "Show full text" }).click();
    const text = report.getByRole("group", { name: "Full text from atlas-tiles" });
    await text.focus();
    await page.keyboard.press("End");
    await expect.poll(() => text.evaluate((box) => box.scrollTop + box.clientHeight >= box.scrollHeight - 1)).toBe(true);
    expect((await text.boundingBox())!.height).toBeLessThanOrEqual(viewport.height / 2 + 1);
    await report.getByRole("button", { name: "Show less" }).click();
    await expect(text).toHaveCount(0);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
