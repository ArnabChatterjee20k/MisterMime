import { test as base, expect, type Page } from "@playwright/test";
import type { FakeControls } from "../src/hub/dev/fake";

export { expect };

// The time in every test. Scenarios count back from it, so clocks on the page never change.
export const NOW = new Date("2030-01-15T12:00:00Z");

// Every test gets a fixed clock, and fails if the page throws or talks to anything but the dev server.
export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`error: ${error.message}`));
      page.on("request", (request) => {
        const url = request.url();
        if (!url.startsWith(`${baseURL}/`) && !/^(data|blob):/.test(url)) problems.push(`request: ${url}`);
      });
      await page.clock.setFixedTime(NOW);
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

// Opens the dashboard on a scenario from src/hub/dev/scenarios.ts. Each page has its own bus.
export const open = (page: Page, scenario: string) => page.goto(`/?scenario=${scenario}`);

// Makes something happen on the bus, as if an agent did it.
export const bus = {
  message: (page: Page, ...args: Parameters<FakeControls["message"]>) => page.evaluate((a) => window.mimeDev.message(...a), args),
  presence: (page: Page, ...args: Parameters<FakeControls["presence"]>) => page.evaluate((a) => window.mimeDev.presence(...a), args),
  connected: (page: Page, on: boolean) => page.evaluate((value) => window.mimeDev.connected(value), on),
  failing: (page: Page, on: boolean) => page.evaluate((value) => window.mimeDev.failing(value), on),
};

// An agent's row in the sidebar. Its label is "<name>, <role>, <status>, <unread>", as far as each applies.
export const agentRow = (page: Page, name: string) =>
  page.getByRole("complementary", { name: "Agents" }).getByRole("button", { name: new RegExp(`^${name}, `) });

// Stops every animation at one moment and returns where everything is, so two moments can be compared
// without waiting. The dashboard moves with SVG animations, which document.getAnimations() leaves out.
export const freezeAt = (page: Page, seconds: number) =>
  page.evaluate((time) => {
    for (const svg of document.querySelectorAll("svg")) {
      svg.pauseAnimations();
      svg.setCurrentTime(time);
    }
    for (const animation of document.getAnimations()) {
      animation.pause();
      animation.currentTime = time * 1000;
    }
    return [...document.querySelectorAll("body *")].map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [element.tagName, x, y, width, height, getComputedStyle(element).opacity].join(" ");
    });
  }, seconds);
