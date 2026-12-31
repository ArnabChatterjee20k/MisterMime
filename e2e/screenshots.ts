import { join } from "node:path";
import { expect, freezeAt, open, test } from "./dashboard";

// Pictures of the main scenarios, for comparing the design before and after a change:
//   bun run screenshots                    into screenshots/
//   SCREENSHOTS=/some/folder bun run screenshots
const OUT = process.env.SCREENSHOTS || "screenshots";
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

// Each picture: its name, the scenario, and the view to open, if not the overview.
const SHOTS: [name: string, scenario: string, at?: string][] = [
  ["empty", "empty"],
  ["one-epic", "epic"],
  ["many-epics", "epics"],
  ["many-agents", "many"],
  ["finished-epic", "many", "epic/meadow"],
  ["epic", "needs", "epic/atlas"],
  ["large-epic", "epics", "epic/harbor"],
  ["everyone", "epic", "everyone"],
  ["offline", "offline"],
  ["needs-you", "needs"],
  ["decision", "needs", "agent/atlas-coordinator"],
  ["long-messages", "long", "agent/atlas-tiles"],
  ["progress", "progress", "agent/atlas-tiles"],
  ["epic-progress", "progress", "epic/atlas"],
  ["long-history", "history", "agent/atlas-tiles"],
  ["slow", "slow"],
  ["errors", "errors"],
  ["disconnected", "disconnected"],
  ["signed-out", "signed-out"],
  ["not-owner", "not-owner"],
];

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use({ viewport, contextOptions: { reducedMotion: "reduce" } });
    for (const [name, scenario, at] of SHOTS) {
      test(name, async ({ page }) => {
        if (scenario === "slow") await page.clock.install();
        await open(page, scenario, at);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await freezeAt(page, 0);
        await page.screenshot({ path: join(OUT, `${name}-${size}.png`), fullPage: true, animations: "disabled" });
      });
    }
  });
}

test("menu-phone", async ({ page }) => {
  await page.setViewportSize(SIZES.phone);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "epics");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.evaluate(() => document.fonts.ready);
  await freezeAt(page, 0);
  await page.screenshot({ path: join(OUT, "menu-phone.png"), animations: "disabled" });
});
