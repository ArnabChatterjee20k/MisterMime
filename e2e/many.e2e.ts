import { expect, menu, open, test } from "./dashboard";

test("finds an agent listed past the first 100 by search", async ({ page }) => {
  await open(page, "many");
  const names = await page.evaluate(() => window.mimeDev.agents());
  expect(names.indexOf("lantern-printer")).toBeGreaterThan(100);

  await page.getByRole("searchbox", { name: "Find an epic or agent" }).fill("lantern-printer");
  const result = page.getByRole("region", { name: "Search results" }).getByRole("link");
  await expect(result).toHaveAccessibleName(/^lantern-printer, worker, /);
  await result.click();
  await expect(page.getByRole("heading", { name: "lantern-printer" })).toBeVisible();
});

test("with over 100 agents, shows the running epics and folds the finished ones", async ({ page }) => {
  await open(page, "many");
  const main = page.getByRole("main");
  for (const place of [main, menu(page)]) {
    await expect(place.getByRole("link", { name: /^atlas/ }).first()).toBeVisible();
    await expect(place.getByRole("link", { name: /^lantern/ }).first()).toBeVisible();
    await expect(place.getByText("Finished epics · 4")).toBeVisible();
    await expect(place.getByRole("link", { name: /^meadow/ })).toHaveCount(0);
  }
  await main.getByText("Finished epics · 4").click();
  await expect(main.getByRole("link", { name: /^meadow/ }).first()).toBeVisible();
});

test("the sidebar unfolds around the finished epic you are in", async ({ page }) => {
  await open(page, "many", "epic/meadow");
  await expect(menu(page).getByRole("link", { name: /^meadow/ })).toHaveAttribute("aria-current", "page");
});
