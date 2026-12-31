import type { Page } from "@playwright/test";
import { bus, expect, open, test } from "./dashboard";

const thread = (page: Page) => page.getByRole("region", { name: "Messages" });
const fromTiles = (page: Page, body: string, extra: object = {}) => bus.message(page, { from: "atlas-tiles", intent: "report", body, ...extra });
const VIEWS = ["agent/atlas-tiles", "epic/atlas"];

for (const at of VIEWS) {
  test(`folds progress reports around what matters: ${at}`, async ({ page }) => {
    await open(page, "progress", at);
    const messages = thread(page);
    for (const kind of ["Result", "Decision", "Blocked"]) await expect(messages.getByText(kind, { exact: true })).toBeVisible();
    await expect(messages.getByText("I can't run the browser tests")).toBeVisible();
    await expect(messages.getByText("Started. I'll measure it first.")).toBeVisible();
    await expect(messages.getByText("Removed the old")).toHaveCount(0);

    const run = messages.getByRole("button", { name: /^3 updates from atlas-tiles/ });
    await run.click();
    await expect(run).toHaveAttribute("aria-expanded", "true");
    await expect(messages.getByText("Removed the old")).toBeVisible();
    await run.click();
    await expect(messages.getByText("Removed the old")).toHaveCount(0);
  });

  test(`shows the date of messages from another day: ${at}`, async ({ page }) => {
    await open(page, "progress", at);
    await expect(thread(page).getByText("Jan 14, 12:40")).toBeVisible();
    await expect(thread(page).getByText("10:30", { exact: true })).toBeVisible();
  });

  test(`shortens a long message until you open it: ${at}`, async ({ page }) => {
    await open(page, "epic", at);
    await fromTiles(page, `${"Many words. ".repeat(120)}The end.`);
    await expect(thread(page).getByText("Many words.")).toBeVisible();
    await expect(thread(page).getByText("The end.")).toHaveCount(0);
    await thread(page).getByRole("button", { name: "Show all" }).click();
    await expect(thread(page).getByText("The end.")).toBeVisible();
    await thread(page).getByRole("button", { name: "Show less" }).click();
    await expect(thread(page).getByText("The end.")).toHaveCount(0);
  });

  test(`shows Markdown, and never HTML from a message: ${at}`, async ({ page }) => {
    await open(page, "epic", at);
    await fromTiles(page, [
      "Use `bun test` in **src**:",
      "",
      "1. first",
      "   - inside",
      "2. second",
      "",
      "| a | b |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "```ts",
      `const wide = "${"x".repeat(400)}";`,
      "```",
      "",
      '<img src=x onerror="throw 1"> [safe](https://example.com/a) [bad](javascript:alert(1)) [data](data:text/html,hi)',
    ].join("\n"));
    const message = thread(page).getByRole("article").filter({ hasText: "const wide" });
    await expect(message.getByText("bun test", { exact: true })).toHaveJSProperty("tagName", "CODE");
    await expect(message.getByRole("listitem")).toHaveCount(3);
    await expect(message.getByRole("cell", { name: "2" })).toBeVisible();
    await expect(message.getByText("<img src=x")).toBeVisible();
    await expect(message.locator("img")).toHaveCount(0);

    const links = message.locator(".message-body a");
    await expect(links).toHaveCount(1);
    await expect(links).toHaveAttribute("href", "https://example.com/a");
    await expect(links).toHaveAttribute("rel", "noopener noreferrer");

    const [codeScrolls, pageFits] = await message.locator("pre").evaluate((pre) => [
      pre.scrollWidth > pre.clientWidth,
      document.documentElement.scrollWidth <= innerWidth && pre.getBoundingClientRect().right <= innerWidth,
    ]);
    expect(codeScrolls).toBe(true);
    expect(pageFits).toBe(true);

    // Space between a code block and the text after it.
    const gap = await message.locator("pre").evaluate((pre) => {
      const code = pre.closest(".md-code")!;
      return code.nextElementSibling!.getBoundingClientRect().top - code.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(8);
  });
}

test("never folds or shortens what waits for you", async ({ page }) => {
  await open(page, "epic", "agent/atlas-search");
  const say = (body: string, extra: object = {}) => bus.message(page, { from: "atlas-search", intent: "report", body, ...extra });
  for (const body of ["One.", "Two.", "Three."]) await say(body, { to: "atlas-coordinator" });
  await say(`${"Many words. ".repeat(120)}May I?`, { intent: "needs_decision", thread: "long" });
  for (const body of ["Four.", "Five.", "Six."]) await say(body, { to: "atlas-coordinator" });
  // What arrived while the conversation was open folds the next time it is opened.
  await expect(thread(page).getByText("Four.")).toBeVisible();
  await page.goto("/?scenario=epic#/everyone");
  await expect(page.getByRole("heading", { name: "Everyone" })).toBeVisible();
  await page.goto("/?scenario=epic#/agent/atlas-search");
  await expect(thread(page).getByText("Six.")).toBeVisible();
  await expect(thread(page).getByText("Four.")).toHaveCount(0);
  await expect(thread(page).getByText("May I?")).toBeVisible();
});

test("keeps your place in a conversation while messages arrive", async ({ page }) => {
  await open(page, "history", "agent/atlas-tiles");
  const messages = thread(page);
  await expect(messages.getByText("Update 400:")).toBeInViewport();

  await fromTiles(page, "Seen at once.");
  await expect(messages.getByText("Seen at once.")).toBeInViewport();

  await messages.evaluate((box) => (box.scrollTop = 500));
  await expect(page.getByRole("button", { name: "Jump to newest" })).toBeVisible();
  await fromTiles(page, "First while away.");
  await fromTiles(page, "Second while away.");
  const jump = page.getByRole("button", { name: "2 new messages" });
  await expect(jump).toBeVisible();
  expect(await messages.evaluate((box) => box.scrollTop)).toBe(500);

  await jump.click();
  await expect(messages.getByText("Second while away.")).toBeInViewport();
  await expect(jump).toHaveCount(0);
});

for (const [device, height] of [["desktop", 900], ["phone", 844]] as const) {
  test(`keeps your place in an epic while messages arrive, on a ${device}`, async ({ page }) => {
    await page.setViewportSize({ width: device === "phone" ? 390 : 1440, height });
    await open(page, "history", "epic/atlas");
    const older = page.getByRole("button", { name: "Show older messages" });
    await older.scrollIntoViewIfNeeded();
    const before = (await older.boundingBox())!.y;
    await fromTiles(page, "While away.");
    const jump = page.getByRole("button", { name: "1 new message" });
    await expect(jump).toBeInViewport();
    expect((await older.boundingBox())!.y).toBe(before);

    await jump.click();
    await expect(thread(page).getByText("While away.")).toBeInViewport();
    await expect(jump).toHaveCount(0);
  });
}

test("keeps the header small on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "progress", "agent/atlas-tiles");
  const top = (await thread(page).boundingBox())!.y;
  expect(top).toBeLessThanOrEqual(120); // With the 56px top bar.
});
