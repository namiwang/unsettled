import { expect, test } from "./playwright";

test("landing page exposes play and demo entry points", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle(/Unsettled/);
  await expect(page.getByRole("heading", { name: "Unsettled" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Play in browser/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Load demo settlement/i })).toBeVisible();
});
