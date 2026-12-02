import { expect, test } from "@playwright/test";
import { open, seed } from "./helpers";

test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

test("clients table and client page show balance and mobility", async ({ page }) => {
  await open(page, "coach");
  await page.goto("/coach/clients");
  await expect(page.locator("table.members thead")).toContainText("Balance");
  await page.locator("table.members a.who").first().click();
  await expect(page.locator(".card", { hasText: "Balance ·" })).toContainText("Push / pull");
  await expect(page.locator(".card", { hasText: "Mobility check" }).first()).toContainText("Not done yet");
});

test("an lb program given to a kg client who trains is converted, and switching units converts back", async ({ page }) => {
  await open(page, "coach");
  await seed(page, `const w = db.workouts[0]; db.sessions.push({ id: 'old', clientId: cid, workoutId: w.id, date: '2026-11-17', mode: 'normal', blocks: w.blocks, todayChanges: [], logs: {}, pain: [], done: true })`);
  await page.goto("/coach/clients");
  await page.locator("table.members a.who").first().click();
  const add = page.locator(".card", { hasText: "Add a program" });
  await expect(add).toBeVisible();
  if (await add.getByRole("button", { name: "Open" }).count()) await add.getByRole("button", { name: "Open" }).click();
  const jersey = page.getByLabel("Program").locator("option", { hasText: /^Jersey Shore Wave Preseason Cycle/ });
  await expect(jersey).toHaveCount(1); // the library loads in the background
  await page.getByLabel("Program").selectOption({ label: (await jersey.innerText()).trim() });
  await page.getByRole("button", { name: "Add program" }).click();
  await expect(page.locator("ul.small li", { hasText: "BB Hip Thrust" }).first()).toContainText("@ 80 kg");
  page.on("dialog", d => d.accept());
  await page.getByLabel("Units").selectOption("lb");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.locator("ul.small li", { hasText: "BB Hip Thrust" }).first()).toContainText("@ 175 lb");
});

test("delete a client: needs their name typed, then everything is gone", async ({ page }) => {
  await open(page, "coach");
  await page.goto("/coach/clients");
  await page.locator("table.members a.who").first().click();
  await page.getByRole("button", { name: /Delete Sam and everything they logged/ }).click();
  const del = page.getByRole("button", { name: "Delete forever" });
  await expect(del).toBeDisabled();
  await page.getByLabel("Type Sam to confirm").fill("sam");
  await del.click();
  await expect(page).toHaveURL(/\/coach\/clients$/);
  await expect(page.getByText("Sam (demo)")).toHaveCount(0);
  const left = await page.evaluate(() => { const db = JSON.parse(localStorage.getItem("twe-demo-v1")!); return db.sessions.length + db.programs.length + db.workouts.length; });
  expect(left).toBe(0);
});

test("a crash on someone's phone shows up under Problems", async ({ page }) => {
  await open(page, "coach");
  // an uncaught error, the way the browser reports one (the test clock holds back timers, so no setTimeout here)
  await page.evaluate(() => { const error = new Error("Cannot read properties of undefined (reading 'sets')"); window.dispatchEvent(new ErrorEvent("error", { error, message: error.message })); });
  await page.goto("/coach/problems");
  await expect(page.locator(".card", { hasText: "reading 'sets'" })).toBeVisible();
  await page.getByRole("button", { name: "Mark fixed" }).click();
  await expect(page.getByText("Nothing's broken")).toBeVisible();
});

test("a new program keeps what was already logged on its days", async ({ page }) => {
  await open(page, "coach");
  // logged yesterday (Mon Nov 30) on the old program
  await seed(page, `const w = db.workouts[0]; db.sessions.push({ id: 'mon', clientId: cid, workoutId: w.id, date: '2026-11-30', mode: 'normal', blocks: w.blocks, todayChanges: [], logs: { x: [{ reps: 8, weight: 20, done: true }] }, pain: [], done: true })`);
  await page.goto("/coach/clients");
  await page.locator("table.members a.who").first().click();
  const add = page.locator(".card", { hasText: "Add a program" });
  await expect(add).toBeVisible();
  if (await add.getByRole("button", { name: "Open" }).count()) await add.getByRole("button", { name: "Open" }).click();
  const opt = page.getByLabel("Program").locator("option", { hasText: /^Euro · Jersey Shore/ });
  await expect(opt).toHaveCount(1);
  await page.getByLabel("Program").selectOption({ label: (await opt.innerText()).trim() });
  await expect(add.getByLabel("Starts")).toHaveValue("2026-11-27");
  await page.getByRole("button", { name: "Add program" }).click();
  await expect(page.locator(".card.flat", { hasText: "Mon, Nov 30" }).locator(".tag", { hasText: "Done" })).toHaveCount(1);
  await expect(page.getByText("Logged outside this program")).toHaveCount(0);
});
