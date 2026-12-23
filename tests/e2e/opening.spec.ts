import { expect, test } from "@playwright/test";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

test("plays once a day, then hands over to the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".opening")).toBeVisible();
  await expect(page.locator(".opening")).toHaveCount(0, { timeout: 8000 });
  await expect(page.getByRole("button", { name: "Open as coach" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Open as coach" })).toBeVisible();
  await expect(page.locator(".opening")).toHaveCount(0);
});

test("a tap skips it", async ({ page }) => {
  await page.goto("/");
  await page.locator(".opening").click();
  await expect(page.locator(".opening")).toHaveCount(0, { timeout: 1500 });
});

test("someone who turned motion off goes straight in", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce", baseURL: "http://localhost:5180" });
  const page = await ctx.newPage();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Open as coach" })).toBeVisible();
  await expect(page.locator(".opening")).toHaveCount(0);
  await ctx.close();
});
