import { expect, test, type Page } from "@playwright/test";
import { open } from "./helpers";

const status = (page: Page, s: object) => page.route("**/api/pay/status", r => r.fulfill({ json: s }));

test("the 10-pack can be paid two ways and goes to Stripe", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-01-31T10:00:00"));
  await status(page, { ready: true, live: true });
  let sent: unknown;
  await page.route("**/api/pay/checkout", r => { sent = r.request().postDataJSON(); return r.fulfill({ json: { url: "/pay.html?done=two" } }); });
  await page.goto("/pay.html");
  const ten = page.locator('[data-pack="in10"]');
  await expect(ten.getByRole("button")).toHaveCount(2);
  await expect(ten).toContainText("$309 today, $309 on February 28. Then it stops.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/pay.png", fullPage: true });
  await ten.getByRole("button", { name: /2 payments/ }).click();
  await expect(page.getByRole("status")).toContainText("first payment went through");
  expect(sent).toEqual({ pack: "in10", plan: "two" });
});

test("nobody can pay before Stripe is connected", async ({ page }) => {
  await status(page, { ready: true, live: true });
  await page.goto("/pay.html");
  await expect(page.getByRole("button", { name: "Pay $618 today" })).toBeEnabled();
  await status(page, { ready: false, live: false });
  await page.reload();
  await expect(page.getByText("Card payments aren't switched on yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay $618 today" })).toBeDisabled();
});

test("the landing page links to paying only once it's live; settings explain the setup", async ({ page }) => {
  await status(page, { ready: true, live: false });
  await page.goto("/start.html");
  await expect(page.locator("#pay-link")).toBeHidden();
  await status(page, { ready: true, live: true });
  await page.reload();
  await expect(page.locator("#pay-link")).toContainText("2 payments of $309");
  await expect(page.locator(".packs li").nth(2)).toContainText("$618 card");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SHOT) await page.addStyleTag({ content: ".sticky { display: none !important }" });
  if (process.env.SHOT) await page.locator("#options").screenshot({ path: process.env.SHOT + "/start.png" });
  await open(page, "coach");
  await page.goto("/coach/settings");
  await expect(page.locator(".card", { hasText: "Payments (Stripe)" })).toContainText("Not connected");
});
