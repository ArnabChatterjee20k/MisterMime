import type { Locator, Page } from "@playwright/test";
import { GRACE_MS } from "../src/hub/ui/live";
import { agentLink, bus, expect, freezeAt, menu, NOW, open, openTimed, test } from "./dashboard";

const PHONE = { width: 390, height: 844 };
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const search = (page: Page) => page.getByRole("searchbox");
const results = (page: Page) => page.getByRole("region", { name: "Search results" });

// What has the focus, whether that can be seen, and whether it is on the screen.
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement as HTMLElement;
    const drawn = (e: Element | null) => e !== null && getComputedStyle(e).outlineStyle !== "none" && parseFloat(getComputedStyle(e).outlineWidth) >= 2;
    // The boxes around these inputs change their border instead, and an epic's card shows it for its link.
    const box = element.closest(".search, .composer-box, .epic-card, .gate-input");
    const accent = box !== null && getComputedStyle(box).borderColor === "rgb(139, 155, 255)";
    const { top, bottom } = element.getBoundingClientRect();
    return {
      name: `${element.tagName} ${element.getAttribute("aria-label") ?? element.textContent}`.slice(0, 80),
      body: element === document.body,
      visible: drawn(element) || drawn(box) || accent,
      onScreen: bottom > 0 && top < innerHeight,
    };
  });

for (const [scenario, at] of [["signed-out", ""], ["needs", ""], ["needs", "epic/atlas"], ["needs", "agent/atlas-coordinator"], ["epic", "everyone"]] as const) {
  test(`the focus can always be seen: ${scenario} ${at}`, async ({ page }) => {
    await open(page, scenario, at);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/^Loading/)).toHaveCount(0);
    const bad: string[] = [];
    let stops = 0;
    for (; stops < 120; stops++) {
      await page.keyboard.press("Tab");
      const stop = await focused(page);
      if (stop.body) break;
      if (!stop.visible || !stop.onScreen) bad.push(stop.name);
    }
    expect(bad).toEqual([]);
    expect(stops).toBeGreaterThan(1);
  });
}

test("a new view takes the focus on its title, the first one doesn't", async ({ page }) => {
  await open(page, "epic");
  await expect(title(page, "Overview")).toBeVisible();
  await expect(page.locator("body")).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(title(page, "Overview")).toBeFocused();

  await menu(page).getByRole("link", { name: /^atlas, / }).press("Enter");
  await expect(title(page, "atlas")).toBeFocused();
  await agentLink(page, "atlas-tiles").press("Enter");
  await expect(title(page, "atlas-tiles")).toBeFocused();
  await page.goBack();
  await expect(title(page, "atlas")).toBeFocused();
});

test("the count of what needs you takes the focus to the list, from any view", async ({ page }) => {
  await open(page, "needs", "agent/atlas-tiles");
  const count = page.getByRole("link", { name: "3 things need you" });
  const list = page.getByRole("heading", { name: "Needs you" });
  await count.press("Enter");
  await expect(list).toBeFocused();
  await count.press("Enter");
  await expect(list).toBeFocused();
});

test("after removing an agent the focus is on the overview's title", async ({ page }) => {
  await open(page, "offline", "agent/atlas-search");
  await page.getByRole("button", { name: "Remove", exact: true }).press("Enter");
  await expect(page.getByRole("button", { name: "Confirm remove" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(title(page, "Overview")).toBeFocused();
});

test("search works with Tab, Enter and Escape", async ({ page }) => {
  await open(page, "epics");
  await search(page).fill("harbor");
  const links = results(page).getByRole("link");
  await expect(page.getByText(/^\d+ results$/)).toHaveAttribute("aria-live", "polite");
  await page.keyboard.press("Tab");
  await expect(links.first()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(links.nth(1)).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(results(page)).toBeHidden();
  await expect(search(page)).toBeFocused();

  await search(page).fill("harbor-webhooks");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(title(page, "harbor-webhooks")).toBeFocused();

  // Going on with Tab after the last result closes them, so they never cover what has the focus.
  await search(page).fill("harbor-webhooks");
  await links.last().focus();
  await page.keyboard.press("Tab");
  await expect(results(page)).toBeHidden();
  expect((await focused(page)).body).toBe(false);
});

test("the focus is not lost when Try again goes away", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await openTimed(page, "disconnected");
  await page.clock.runFor(GRACE_MS + 1000);
  await page.getByRole("button", { name: "Try again" }).focus();
  await bus.connected(page, true);
  await page.clock.runFor(5000);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(title(page, "Overview")).toBeFocused();
});

test("a new request is announced once, other messages never", async ({ page }) => {
  await open(page, "epic");
  await expect(title(page, "Overview")).toBeVisible();
  await expect(page.getByText(/^Loading/)).toHaveCount(0);
  // Everything any live region says from now on, but the count of search results.
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    new MutationObserver((changes) => {
      for (const { target, addedNodes } of changes) {
        const region = (target instanceof Element ? target : target.parentElement)?.closest("[aria-live], [role=status], [role=alert]");
        if (region && (addedNodes.length || target.nodeType === Node.TEXT_NODE)) said.push(region.textContent!.trim());
      }
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  });
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);

  await bus.message(page, { from: "atlas-tiles", to: "you", body: "Tiles are cached.", intent: "report" });
  await bus.message(page, { from: "atlas-tiles", to: "atlas-coordinator", body: "Which cache?", intent: "ask" });
  await bus.message(page, { from: "atlas-tiles", to: "you", body: "May I use red?", intent: "needs_decision" });
  await expect.poll(said).toEqual(["New request from atlas-tiles"]);
  await bus.presence(page, "atlas-tiles", "offline");
  await bus.message(page, { from: "atlas-tiles", to: "you", body: "And blue?", intent: "needs_decision" });
  await expect.poll(said).toEqual(["New request from atlas-tiles", "New request from atlas-tiles"]);
});

test("nothing moves when motion is off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page, "needs");
  const moving = () =>
    page.locator("body *").evaluateAll(
      (all) => all.filter((e) => parseFloat(getComputedStyle(e).transitionDuration) > 0 || getComputedStyle(e).animationName !== "none").length,
    );
  expect(await moving()).toBeGreaterThan(0);
  await page.getByRole("switch", { name: "Motion" }).click();
  await expect.poll(moving).toBe(0);
  // Robots and the logo move with SVG, which CSS doesn't stop.
  expect(await freezeAt(page, 1.7)).toEqual(await freezeAt(page, 1));
});

// axe leaves out controls that are switched off, but they still have to be read.
test("inactive buttons and hints can be read", async ({ page }) => {
  const contrast = (locator: Locator) =>
    locator.evaluate((element) => {
      const rgb = (color: string) => color.match(/[\d.]+/g)!.map(Number);
      let behind: Element | null = element;
      while (behind && (rgb(getComputedStyle(behind).backgroundColor)[3] ?? 1) === 0) behind = behind.parentElement;
      const light = (color: string) => {
        const [r, g, b] = rgb(color).slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const [a, b] = [light(getComputedStyle(element).color), light(getComputedStyle(behind!).backgroundColor)].sort((x, y) => y - x);
      return Number(getComputedStyle(element).opacity) === 1 ? (a! + 0.05) / (b! + 0.05) : 0;
    });
  await open(page, "needs");
  const reply = page.getByRole("button", { name: "Send reply" }).first();
  await expect(reply).toHaveAttribute("aria-disabled", "true");
  expect(await contrast(reply)).toBeGreaterThan(4.5);
  await open(page, "needs", "agent/atlas-tiles");
  const send = page.getByRole("button", { name: "Send message" });
  await expect(send).toHaveAttribute("aria-disabled", "true");
  expect(await contrast(send)).toBeGreaterThan(4.5);
  await open(page, "signed-out");
  const signIn = page.getByRole("button", { name: "Sign in" });
  await expect(signIn).toBeDisabled();
  expect(await contrast(signIn)).toBeGreaterThan(4.5);
});

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("the open menu keeps the focus, and the page behind it can't be reached", async ({ page }) => {
    await open(page, "epic");
    await page.getByRole("button", { name: "Open menu" }).click();
    const close = page.getByRole("button", { name: "Close menu" });
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("button", { name: /^Sign out/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await menu(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
    const reachable = () => page.getByRole("main").evaluate((element) => element.closest("[inert]") === null);
    expect(await reachable()).toBe(false);

    // The view you are already in closes it too.
    await menu(page).getByRole("link", { name: /^Overview/ }).click();
    await expect(menu(page)).toBeHidden();

    // So does a screen that turns wide.
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(reachable).toBe(true);
  });

  test("controls are large enough to touch", async ({ page }) => {
    // Not links in a message's text, and not an epic's name: its whole card is the link.
    const small = () =>
      page.locator("a, button, summary, input, textarea").evaluateAll((elements) =>
        elements
          .filter((e) => e.checkVisibility() && !e.matches(".skip") && !e.closest(".md, h3"))
          .map((e) => ({ name: `${e.className} ${e.textContent}`.slice(0, 50), box: e.getBoundingClientRect() }))
          .filter(({ box }) => box.width < 24 || box.height < 24)
          .map(({ name, box }) => `${name}: ${box.width}x${box.height}`),
      );
    for (const [scenario, at] of [["old-needs", ""], ["epics", "epic/harbor"], ["needs", "agent/atlas-coordinator"], ["signed-out", ""]] as const) {
      await open(page, scenario, at);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText(/^Loading/)).toHaveCount(0);
      expect.soft(await small(), `${scenario} ${at}`).toEqual([]);
    }
    await open(page, "needs");
    for (const name of ["Approve", "Deny", "Send reply", "Open menu"]) {
      const box = (await page.getByRole("button", { name }).first().boundingBox())!;
      expect.soft(Math.min(box.height, box.width), name).toBeGreaterThanOrEqual(40);
    }
  });
});

test("nothing scrolls sideways at 200% on a 1280px screen, or at 360px", async ({ page }) => {
  for (const width of [640, 360]) {
    await page.setViewportSize({ width, height: 512 });
    for (const [scenario, at] of [["epics", ""], ["old-needs", ""], ["epics", "epic/harbor"], ["long", "agent/a-very-long-agent-name-32-letters"], ["epic", "everyone"], ["errors", ""], ["empty", ""], ["not-owner", ""]] as const) {
      await open(page, scenario, at);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${scenario} ${at} at ${width}`).toBeLessThanOrEqual(width);
    }
  }
});
