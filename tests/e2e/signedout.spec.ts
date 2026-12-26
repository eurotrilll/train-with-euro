import { expect, test } from "@playwright/test";

const FORM = "https://form.jotform.com/262427502588058";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("twe-opening", "never"));
  // A stand-in for Jotform that reports its height the way the real form does
  await page.route("https://form.jotform.com/**", r => r.fulfill({ contentType: "text/html",
    body: `<p>the form</p><script>parent.postMessage("setHeight:1500:262427502588058", "*")</script>` }));
});

test("front page: the application form and where clients train, no sign-in", async ({ page }) => {
  for (const path of ["/", "/w/123", "/progress"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Apply for coaching" })).toBeVisible();
    await expect(page.locator("iframe")).toHaveAttribute("src", FORM);
    await expect(page.getByText("You train in the Relay app")).toBeVisible();
    await expect(page.getByText(/sign.in/i)).toHaveCount(0);
    await expect(page.locator("input")).toHaveCount(0);
  }
  await expect(page.locator("iframe")).toHaveCSS("height", "1500px");
});

test("the coach can still get in, from the front page or a link to a coach screen", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Coach", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Coach sign-in" })).toBeVisible();
  await page.goto("/client/abc");
  await expect(page.getByRole("heading", { name: "Coach sign-in" })).toBeVisible();
  await page.goto("/coach/clients");
  await page.getByText("Open as coach").click();
  await expect(page.getByRole("heading", { name: "Coach sign-in" })).toHaveCount(0);
  await expect(page).toHaveURL(/\/coach\/clients$/);
});

test("landing page: no client sign-in, and it names Relay", async ({ page }) => {
  await page.goto("/start.html");
  await expect(page.getByText(/sign-in/i)).toHaveCount(0);
  await expect(page.locator("#options").getByText("in the Relay app")).toHaveCount(2);
  await expect(page.getByText("Train With Euro app")).toHaveCount(0);
});

test("landing page: a client's words open when their photo is tapped", async ({ page }) => {
  await page.goto("/start.html");
  const quote = page.getByText("Euro is incredibly patient");
  await expect(page.getByText("Their story")).toHaveCount(2);
  await expect(quote).toBeHidden();
  await page.locator("summary", { hasText: "Kash" }).click();
  await expect(quote).toBeVisible();
  await expect(page.getByText("I really love working with Euro")).toBeHidden();
  await page.locator("summary", { hasText: "Kash" }).click();
  await expect(quote).toBeHidden();
});

test("front page: prices and the landing page come before the form", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("$75 a session in person")).toBeVisible();
  await expect(page.getByRole("link", { name: "See results, packs and how it works" })).toHaveAttribute("href", "/start");
});

test("a mistyped address says so, with a way back", async ({ page }) => {
  await page.goto("/aply");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByRole("link", { name: "Apply for coaching" }).click();
  await expect(page.getByRole("heading", { name: "Apply for coaching" })).toBeVisible();
});

test("an invite link that isn't valid says so", async ({ page }) => {
  await page.goto("/join?code=NOPE-NOPE");
  await expect(page.getByRole("heading", { name: "Invite not found" })).toBeVisible();
});

test("landing page: nothing runs off the side at any width", async ({ page }) => {
  await page.goto("/start.html");
  for (const width of [320, 340, 360, 375, 393, 600, 820, 821, 840, 900, 960, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `at ${width}px`).toBeLessThanOrEqual(0);
  }
});
