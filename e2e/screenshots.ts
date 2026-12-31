import { join } from "node:path";
import { agentRow, expect, freezeAt, open, test } from "./dashboard";

// Pictures of the main scenarios, for comparing the design before and after a change:
//   bun run screenshots                    into screenshots/
//   SCREENSHOTS=/some/folder bun run screenshots
const OUT = process.env.SCREENSHOTS || "screenshots";
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

// Each picture: its name, the scenario, and the agent to open, if any.
const SHOTS: [name: string, scenario: string, agent?: string][] = [
  ["empty", "empty"],
  ["one-epic", "epic"],
  ["many-epics", "epics"],
  ["offline", "offline"],
  ["needs-you", "needs"],
  ["decision", "needs", "atlas-coordinator"],
  ["long-messages", "long", "atlas-tiles"],
  ["long-history", "history", "atlas-tiles"],
  ["slow", "slow"],
  ["errors", "errors"],
  ["disconnected", "disconnected"],
  ["signed-out", "signed-out"],
  ["not-owner", "not-owner"],
];

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use({ viewport, contextOptions: { reducedMotion: "reduce" } });
    for (const [name, scenario, agent] of SHOTS) {
      test(name, async ({ page }) => {
        if (scenario === "slow") await page.clock.install();
        await open(page, scenario);
        if (agent) await agentRow(page, agent).click();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await freezeAt(page, 0);
        await page.screenshot({ path: join(OUT, `${name}-${size}.png`), fullPage: true, animations: "disabled" });
      });
    }
  });
}
