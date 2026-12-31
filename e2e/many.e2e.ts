import { agentRow, expect, open, test } from "./dashboard";

test("finds an agent listed past the first 100 by search", async ({ page }) => {
  await open(page, "many");
  const names = await page.evaluate(() => window.mimeDev.agents());
  expect(names.indexOf("lantern-printer")).toBeGreaterThan(100);

  await page.getByRole("searchbox", { name: "Jump to an agent" }).fill("lantern-printer");
  await expect(agentRow(page, "lantern-printer")).toHaveAccessibleName(/^lantern-printer, worker, /);
  await agentRow(page, "lantern-printer").click();
  await expect(page.getByRole("heading", { name: "lantern-printer" })).toBeVisible();
});
