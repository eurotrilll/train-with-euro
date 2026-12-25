import { expect, test } from "@playwright/test";

test("plays once a day, then hands over to the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".opening")).toBeVisible();
  await expect(page.locator(".opening")).toHaveCount(0, { timeout: 8000 });
  await expect(page.getByRole("heading", { name: "Apply for coaching" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Apply for coaching" })).toBeVisible();
  await expect(page.locator(".opening")).toHaveCount(0);
});

test("a tap skips it", async ({ page }) => {
  await page.goto("/");
  await page.locator(".opening").click();
  await expect(page.locator(".opening")).toHaveCount(0, { timeout: 1500 });
});

test("Reduce Motion: still shows, but only fades, on the app and the landing page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const url of ["/?intro", "/start.html?intro"]) {
    await page.goto(url);
    await expect(page.locator(".opening")).toBeVisible();
    expect(await page.locator(".op-mark").evaluate(e => getComputedStyle(e).animationName)).toBe("none");
    expect(await page.locator(".opening video").evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    await expect(page.locator(".opening")).toHaveCount(0, { timeout: 8000 });
  }
});

test("app left open in the background: plays when it comes back the next day, not the same day", async ({ page }) => {
  await page.goto("/");
  await page.locator(".opening").click();
  await expect(page.locator(".opening")).toHaveCount(0);
  const comeBack = () => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
  await comeBack();
  await expect(page.locator(".opening")).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("twe-opening", "2020-1-1"));
  await comeBack();
  await expect(page.locator(".opening")).toBeVisible();
});

test("landing page: plays on the first visit, a scroll skips it, and the app doesn't play it again that day", async ({ page }) => {
  await page.goto("/start.html");
  await expect(page.locator(".opening")).toBeVisible();
  await page.mouse.wheel(0, 300);
  await expect(page.locator(".opening")).toHaveCount(0, { timeout: 1500 });
  await expect(page.getByRole("link", { name: /Apply for coaching/ }).first()).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Apply for coaching" })).toBeVisible();
  await expect(page.locator(".opening")).toHaveCount(0);
});

test("landing page: finishes by itself, and a link to a section skips it", async ({ page }) => {
  await page.goto("/start.html#options");
  await expect(page.locator("#options")).toBeInViewport();
  await expect(page.locator(".opening")).toHaveCount(0);
  await page.goto("/start.html?intro");
  await expect(page.locator(".opening")).toBeVisible();
  await expect(page.locator(".opening")).toHaveCount(0, { timeout: 4000 }); // the short version: about 3 seconds
});
