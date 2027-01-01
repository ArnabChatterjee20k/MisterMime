import { join } from "node:path";
import { GRACE_MS } from "../src/hub/ui/live";
import { expect, freezeAt, NOW, open, openTimed, test } from "./dashboard";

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
  ["offline-epic", "many", "epic/meadow"],
  ["epic", "needs", "epic/atlas"],
  ["large-epic", "epics", "epic/harbor"],
  ["everyone", "epic", "everyone"],
  ["offline", "offline"],
  ["needs-you", "needs"],
  ["old-needs", "old-needs"],
  ["decision", "needs", "agent/atlas-coordinator"],
  ["long-messages", "long", "agent/atlas-tiles"],
  ["progress", "progress", "agent/atlas-tiles"],
  ["epic-progress", "progress", "epic/atlas"],
  ["long-history", "history", "agent/atlas-tiles"],
  ["slow", "slow"],
  ["slow-conversation", "slow", "agent/atlas-tiles"],
  ["errors", "errors"],
  ["errors-conversation", "errors", "agent/atlas-tiles"],
  ["disconnected", "disconnected"],
  ["signed-out", "signed-out"],
  ["not-owner", "not-owner"],
];

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use({ viewport, contextOptions: { reducedMotion: "reduce" } });
    for (const [name, scenario, at] of SHOTS) {
      test(name, async ({ page }) => {
        // These depend on how much time has passed.
        const timed = ["slow", "disconnected"].includes(scenario);
        if (timed) await page.clock.install({ time: NOW });
        await (timed ? openTimed : open)(page, scenario, at);
        // Long enough for a lost connection to be shown.
        if (scenario === "disconnected") await page.clock.runFor(GRACE_MS + 1000);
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
