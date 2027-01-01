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
  // Failing before the first read would leave nothing to answer.
  await expect(item(page, "Which color?")).toBeVisible();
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

test("a double click answers once, also without the live connection", async ({ page }) => {
  await open(page, "epic");
  await ask(page, "May I use red?", { intent: "needs_decision" });
  await bus.connected(page, false);
  await button(page, "May I use red?", "Approve").dblclick();
  await expect(item(page, "May I use red?")).toHaveCount(0);
  await page.evaluate(() => (location.hash = "#/agent/atlas-tiles"));
  await expect(page.getByRole("main").getByText("Approved.")).toHaveCount(1);
});

test("a request can be answered in the conversation, whatever its kind", async ({ page }) => {
  await open(page, "epic", "agent/atlas-tiles");
  const thread = page.getByRole("region", { name: "Messages" });
  const message = (text: string) => thread.getByRole("article").filter({ hasText: text }).first();
  await ask(page, "Which color?");
  await ask(page, "I can't read the palette.", { intent: "blocked" });
  await expect(message("Which color?").getByRole("button", { name: "Approve" })).toHaveCount(0);

  await message("Which color?").getByRole("textbox").fill("Blue");
  await page.keyboard.press("Enter");
  await expect(message("Which color?")).toContainText("Answered");
  await expect(message("Which color?")).toBeFocused();
  await expect(thread.getByRole("article").last()).toContainText("Blue");
  await expect(message("I can't read the palette.").getByRole("textbox")).toBeVisible();
});

test("a dismissed request isn't called answered in the conversation", async ({ page }) => {
  await open(page, "epic");
  await ask(page, "Which color?");
  await button(page, "Which color?", "Dismiss").click();
  await page.evaluate(() => (location.hash = "#/agent/atlas-tiles"));
  const message = page.getByRole("article").filter({ hasText: "Which color?" });
  await expect(message).toBeVisible();
  await expect(message.getByRole("textbox")).toHaveCount(0);
  await expect(message).not.toContainText("Answered");
});

test("shows a request's Markdown, and opens it when the focus moves past its first lines", async ({ page }) => {
  await open(page, "epic");
  const steps = Array.from({ length: 12 }, (_, step) => `- step ${step + 1}`).join("\n");
  await ask(page, `May I run **both** steps?\n\n${steps}\n\n\`\`\`sh\nmake tiles\n\`\`\``, { intent: "needs_decision" });
  const request = queue(page).locator(".need");
  await expect(request.locator("strong")).toHaveText("both");
  await expect(request.getByRole("button", { name: "Show full text" })).toBeVisible();
  await request.locator("pre").focus();
  await expect(request.getByRole("button", { name: "Show less" })).toBeVisible();
  await request.getByRole("button", { name: "Show less" }).click();
  await expect(request.getByRole("button", { name: "Show full text" })).toBeVisible();
  await expect(request.getByText("both")).toBeInViewport();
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
  await expect(page.getByRole("region", { name: "Recent activity" })).toContainText("“May I use red?” Approved.");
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

const older = (page: Page) => queue(page).getByRole("group").filter({ has: page.locator("summary", { hasText: "Older" }) });
const openOlder = (page: Page) => queue(page).locator("summary", { hasText: "Older" }).click();
const pill = (page: Page, name: string) => page.getByRole("link", { name, exact: true });

test("only requests from today count, wherever they are counted", async ({ page }) => {
  await open(page, "old-needs");
  await expect(queue(page).getByRole("heading", { name: "Needs you 2" })).toBeVisible();
  await expect(queue(page).getByRole("listitem")).toHaveCount(2);
  await expect(pill(page, "2 things need you")).toBeVisible();
  await expect(queue(page).locator("summary")).toHaveText("Older · 3");

  // A request from today makes an epic with nobody online a running one. Old requests don't.
  const running = page.getByRole("region", { name: "Epics", exact: true });
  await expect(running.getByRole("link", { name: /atlas/ }).first()).toBeVisible();
  await expect(running.getByRole("link", { name: /lantern/ }).first()).toBeVisible();
  await expect(running.getByRole("link", { name: /meadow/ })).toHaveCount(0);
  await expect(running.getByText("1 thing needs you")).toHaveCount(2);
});

test("a removed agent's requests are left out", async ({ page }) => {
  await open(page, "old-needs");
  await openOlder(page);
  await expect(queue(page).getByRole("listitem")).toHaveCount(5);
  await expect(queue(page)).not.toContainText("harbor-forms");
});

test("an older request can still be answered", async ({ page }) => {
  await open(page, "old-needs");
  await openOlder(page);
  await reply(page, "Should the parser accept tabs?").fill("Yes");
  await reply(page, "Should the parser accept tabs?").press("Enter");
  await expect(item(page, "Should the parser accept tabs?")).toHaveCount(0);
  await expect(queue(page).locator("summary")).toHaveText("Older · 2");
});

test("dismisses a request without sending anything, for good", async ({ page }) => {
  await open(page, "old-needs");
  await button(page, "Ship the new tiles", "Dismiss").click();
  await expect(item(page, "Ship the new tiles")).toContainText("Dismissed");
  await expect(item(page, "Ship the new tiles")).toBeFocused();
  await expect(pill(page, "1 thing needs you")).toBeVisible();

  await page.goto("/?scenario=old-needs#/agent/atlas-coordinator");
  await page.reload();
  await expect(page.getByRole("main").getByText("Ship the new tiles")).toBeVisible();
  await expect(page.getByRole("main").getByText(/Approved|Denied/)).toHaveCount(0);
  await expect(pill(page, "1 thing needs you")).toBeVisible();
});

test("undoes a dismissal with the keyboard", async ({ page }) => {
  await open(page, "old-needs");
  await button(page, "Ship the new tiles", "Dismiss").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(button(page, "Ship the new tiles", "Undo")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(item(page, "Ship the new tiles")).toBeFocused();
  await expect(button(page, "Ship the new tiles", "Approve")).toBeVisible();
  await expect(pill(page, "2 things need you")).toBeVisible();
});

test("the time to undo passes, but not while Undo has the focus", async ({ page }) => {
  await page.clock.install();
  await open(page, "old-needs");
  await button(page, "Ship the new tiles", "Dismiss").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(button(page, "Ship the new tiles", "Undo")).toBeFocused();
  await page.clock.runFor(30_000);
  await expect(button(page, "Ship the new tiles", "Undo")).toBeFocused();
  await item(page, "Ship the new tiles").focus();
  await page.clock.runFor(11_000);
  await expect(item(page, "Ship the new tiles")).toHaveCount(0);
  await expect(item(page, "Should wide tables")).toBeFocused();
});

test("dismisses all the older ones at once, and undoes it", async ({ page }) => {
  await open(page, "old-needs");
  await openOlder(page);
  await older(page).getByRole("button", { name: "Dismiss all" }).click();
  await expect(older(page)).toContainText("Dismissed 3 older requests");
  await expect(queue(page).getByRole("listitem")).toHaveCount(2);
  await older(page).getByRole("button", { name: "Undo" }).click();
  await expect(queue(page).getByRole("listitem")).toHaveCount(5);
});

test("with only older ones left, says so and doesn't say all clear", async ({ page }) => {
  await open(page, "old-needs");
  await button(page, "Ship the new tiles", "Dismiss").click();
  await button(page, "Should wide tables", "Dismiss").click();
  await expect(queue(page)).toContainText("Nothing new is waiting on you, only 3 requests older than a day.");
  await expect(pill(page, "3 older requests")).toBeVisible();
  await expect(page.getByText("All clear")).toHaveCount(0);

  await openOlder(page);
  await older(page).getByRole("button", { name: "Dismiss all" }).click();
  await expect(queue(page)).toContainText("All clear");
  await expect(pill(page, "All clear")).toBeVisible();
});

test("an epic with only old requests still lists them", async ({ page }) => {
  await open(page, "old-needs", "epic/meadow");
  await expect(queue(page)).toContainText("Nothing new is waiting on you in meadow, only 2 requests older than a day.");
});
