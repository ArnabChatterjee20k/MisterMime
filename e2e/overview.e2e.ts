import { agentRow, bus, expect, freezeAt, open, test } from "./dashboard";

test("explains how to start when nobody is on the bus", async ({ page }) => {
  await open(page, "empty");
  await expect(page.getByRole("heading", { name: "No agents yet" })).toBeVisible();
});

test("sums up the bus and what needs you", async ({ page }) => {
  await open(page, "needs");
  await expect(page.getByText("5 of 5 agents online. 3 things need you.")).toBeVisible();
  const needs = page.getByRole("region", { name: "Needs you" });
  await expect(needs).toContainText("I recommend memory");
  await expect(needs).toContainText("I can't reach the sample map server");
  await expect(needs).toContainText("Do you want the summary in English only?");
  // Already answered.
  await expect(needs).not.toContainText("old search links");
});

test("shows every worker of a large epic", async ({ page }) => {
  await open(page, "epics");
  await expect(page.getByText("37 of 38 agents online.")).toBeVisible();
  const workers = page.getByRole("complementary", { name: "Agents" }).getByRole("button", { name: /^harbor-.*, worker, / });
  await expect(workers).toHaveCount(28);
});

test("opens an agent from the overview", async ({ page }) => {
  await open(page, "needs");
  await page.getByRole("button", { name: "Open what needs you" }).click();
  await expect(page.getByRole("heading", { name: "notes-main" })).toBeVisible();
});

test("follows agents and messages as they arrive", async ({ page }) => {
  await open(page, "epic");
  await expect(agentRow(page, "atlas-tiles")).toBeVisible();

  await bus.presence(page, "atlas-tiles", "offline");
  await expect(agentRow(page, "atlas-tiles")).toHaveAccessibleName(/offline/);
  await bus.presence(page, "late-main", "working");
  await expect(agentRow(page, "late-main")).toBeVisible();

  await bus.message(page, { from: "atlas-search", body: "May I rename the search page?", intent: "needs_decision", thread: "rename" });
  await expect(page.getByRole("button", { name: "1 thing needs you" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Recent activity" })).toContainText("May I rename the search page?");
});

test("shows nothing live while disconnected, and the rest after a reload", async ({ page }) => {
  await open(page, "epic");
  await expect(agentRow(page, "atlas-tiles")).toBeVisible();
  await bus.connected(page, false);
  await bus.message(page, { from: "atlas-tiles", body: "Lost on the way" });
  await bus.connected(page, true);
  await bus.message(page, { from: "atlas-tiles", body: "Back again" });
  const activity = page.getByRole("region", { name: "Recent activity" });
  await expect(activity).toContainText("Back again");
  await expect(activity).not.toContainText("Lost on the way");
});

test("fills in once slow requests finish", async ({ page }) => {
  await page.clock.install();
  await open(page, "slow");
  await expect(page.getByText("atlas-coordinator")).toHaveCount(0);
  await page.clock.runFor(3000);
  await expect(agentRow(page, "atlas-coordinator")).toBeVisible();
});

test("still opens when the hub fails", async ({ page }) => {
  await open(page, "errors");
  await expect(page.getByRole("button", { name: "Sign out owner@example.com" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Agents" })).toBeVisible();
});

for (const [reducedMotion, name] of [
  ["reduce", "stands still when the system asks for less motion"],
  ["no-preference", "moves otherwise"],
] as const) {
  test(name, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await open(page, "epic");
    await expect(agentRow(page, "atlas-tiles")).toBeVisible();
    const before = await freezeAt(page, 1);
    const after = await freezeAt(page, 1.7);
    if (reducedMotion === "reduce") expect(after).toEqual(before);
    else expect(after).not.toEqual(before);
    await expect(page.getByRole("switch", { name: "Motion" })).toBeChecked({ checked: reducedMotion !== "reduce" });
  });
}

test("lets you turn motion off, and remembers it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page, "epic");
  const motion = page.getByRole("switch", { name: "Motion" });
  await expect(motion).toBeChecked();
  await motion.click();
  await expect(motion).not.toBeChecked();
  await page.reload();
  await expect(motion).not.toBeChecked();
});
