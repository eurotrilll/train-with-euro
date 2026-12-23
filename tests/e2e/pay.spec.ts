import { expect, test, type Page } from "@playwright/test";
import { open } from "./helpers";

const status = (page: Page, s: object) => page.route("**/api/pay/status", r => r.fulfill({ json: s }));

test("the $600 pack can be paid three ways and goes to Stripe", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-01-31T10:00:00"));
  await status(page, { ready: true, live: true, klarna: true });
  let sent: unknown;
  await page.route("**/api/pay/checkout", r => { sent = r.request().postDataJSON(); return r.fulfill({ json: { url: "/pay.html?done=two" } }); });
  await page.goto("/pay.html");
  const ten = page.locator('[data-pack="in10"]');
  await expect(ten.getByRole("button")).toHaveCount(3);
  await expect(ten).toContainText("$300 today, $300 on February 28. Then it stops.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/pay.png", fullPage: true });
  await ten.getByRole("button", { name: /2 payments/ }).click();
  await expect(page.getByRole("status")).toContainText("first payment went through");
  expect(sent).toEqual({ pack: "in10", plan: "two" });
});

test("Klarna hides when it's off, and nobody can pay before Stripe is connected", async ({ page }) => {
  await status(page, { ready: true, live: true, klarna: false });
  await page.goto("/pay.html");
  await expect(page.getByRole("button", { name: "Pay $600 today" })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Klarna/ })).toHaveCount(0);
  await status(page, { ready: false, live: false, klarna: false });
  await page.reload();
  await expect(page.getByText("Card payments aren't switched on yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay $600 today" })).toBeDisabled();
});

test("the landing page links to paying only once it's live; settings explain the setup", async ({ page }) => {
  await status(page, { ready: true, live: false, klarna: true });
  await page.goto("/start.html");
  await expect(page.locator("#pay-link")).toBeHidden();
  await status(page, { ready: true, live: true, klarna: true });
  await page.reload();
  await expect(page.locator("#pay-link")).toContainText("2 payments of $300 or with Klarna");
  await open(page, "coach");
  await page.goto("/coach/settings");
  await expect(page.locator(".card", { hasText: "Payments (Stripe)" })).toContainText("Not connected");
});
