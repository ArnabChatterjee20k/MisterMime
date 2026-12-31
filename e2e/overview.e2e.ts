import { agentLink, bus, expect, freezeAt, menu, open, test } from "./dashboard";

test("explains how to start when there are no agents", async ({ page }) => {
  await open(page, "empty");
  await expect(page.getByRole("heading", { name: "No agents yet" })).toBeVisible();
});

test("starts with what needs you", async ({ page }) => {
  await open(page, "needs");
  await expect(page.getByText("1 epic running, 5 of 5 agents online")).toBeVisible();
  const needs = page.getByRole("region", { name: "Needs you" });
  await expect(needs).toContainText("I recommend memory");
  await expect(needs).toContainText("I can't reach the sample map server");
  await expect(needs).toContainText("Do you want the summary in English only?");
  // Already answered.
  await expect(needs).not.toContainText("old search links");
});

test("shows each epic with its coordinator, workers and what waits for you", async ({ page }) => {
  await open(page, "epics");
  await expect(page.getByText("37 of 38 agents online")).toBeVisible();
  const harbor = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "harbor" }) });
  await expect(harbor).toContainText("harbor-coordinator");
  await expect(harbor).toContainText("28 workers");
  await expect(harbor).toContainText("1 thing needs you");
  await expect(page.getByRole("article")).toHaveCount(3);
});

test("follows agents and messages as they arrive", async ({ page }) => {
  await open(page, "epic", "epic/atlas");
  await expect(agentLink(page, "atlas-tiles")).toBeVisible();

  await bus.presence(page, "atlas-tiles", "idle");
  await expect(agentLink(page, "atlas-tiles")).toHaveAccessibleName(/idle/);
  await bus.presence(page, "late-main", "working");
  await expect(menu(page).getByRole("link", { name: /^late-main, / })).toBeVisible();

  await bus.message(page, { from: "atlas-search", body: "May I rename the search page?", intent: "needs_decision", thread: "rename" });
  await expect(page.getByRole("link", { name: "1 thing needs you", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Needs you" })).toContainText("May I rename the search page?");
  await expect(page.getByRole("region", { name: "Messages" })).toContainText("May I rename the search page?");
});

test("shows nothing live while disconnected, and the rest after a reload", async ({ page }) => {
  await open(page, "epic");
  await expect(page.getByRole("heading", { name: "atlas" })).toBeVisible();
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
  await expect(page.getByText("Loading agents…")).toBeVisible();
  await expect(page.getByText("No agents yet")).toHaveCount(0);
  await expect(page.getByText("All clear")).toHaveCount(0);
  await page.clock.runFor(3000);
  await expect(page.getByRole("article")).toContainText("atlas-coordinator");
});

test("still opens when the hub fails", async ({ page }) => {
  await open(page, "errors");
  await expect(page.getByRole("button", { name: "Sign out owner@example.com" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("The hub didn't answer");
  await expect(page.getByText("All clear")).toHaveCount(0);
  await expect(page.getByText("None yet")).toHaveCount(0);
  await expect(page.getByText("No agents yet")).toHaveCount(0);
});

for (const [reducedMotion, name] of [
  ["reduce", "stands still when the system asks for less motion"],
  ["no-preference", "moves otherwise"],
] as const) {
  test(name, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await open(page, "epic");
    await expect(page.getByRole("article")).toBeVisible();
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
