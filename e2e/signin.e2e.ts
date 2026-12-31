import { expect, open, test } from "./dashboard";

test("signs in, and out again", async ({ page }) => {
  await open(page, "signed-out");
  const signIn = page.getByRole("button", { name: "Sign in" });
  await expect(signIn).toBeDisabled();

  await page.getByLabel("Email").fill("owner@example.com");
  await page.getByLabel("Password").fill("anything");
  await signIn.click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out owner@example.com" }).click();
  await expect(signIn).toBeVisible();
});

test("says why signing in failed", async ({ page }) => {
  await open(page, "signed-out");
  await page.getByLabel("Email").fill("owner@example.com");
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText(/Invalid credentials/);
});

test("keeps out someone who isn't an owner", async ({ page }) => {
  await open(page, "not-owner");
  await expect(page.getByRole("heading", { name: "Not an owner yet" })).toBeVisible();
  await expect(page.getByText("atlas-coordinator")).toHaveCount(0);

  await page.getByRole("button", { name: "Use another account" }).click();
  await expect(page.getByLabel("Email")).toBeVisible();
});
