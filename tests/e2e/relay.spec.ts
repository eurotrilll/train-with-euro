import { expect, test } from "@playwright/test";
import { open, seed } from "./helpers";

const n = (scheduled: number, done: number, missed: number) => ({ scheduled, done, skipped: 0, missed });
const SNAP = {
  at: "2026-11-30T15:00:00.000Z", today: "2026-11-30", athletes: [
    { id: "ath_1", name: "Coach Demo", isCoach: true, tags: [], programs: ["Own"], today: n(0, 0, 0), week: n(3, 3, 0), month: n(9, 9, 0), lastDone: "2026-11-29", next: { date: "2026-12-01", title: "Squat" } },
    { id: "ath_2", name: "Alex", isCoach: false, tags: ["1:1"], programs: ["Alex · Strength"], today: n(1, 1, 0), week: n(3, 3, 0), month: n(12, 11, 1), lastDone: "2026-11-30", next: { date: "2026-12-02", title: "Lower" } },
    { id: "ath_3", name: "Kim", isCoach: false, tags: [], programs: ["Kim · Rebuild"], today: n(0, 0, 0), week: n(0, 0, 0), month: n(4, 4, 0), lastDone: "2026-11-20" },
    { id: "ath_4", name: "Jo", isCoach: false, tags: [], programs: ["Jo · Runs"], today: n(1, 0, 0), week: n(4, 2, 1), month: n(12, 9, 2), lastDone: "2026-11-28", next: { date: "2026-11-30", title: "Intervals" } },
  ],
};
const WORKOUTS = { ath_2: [
  { id: "wkt_1", date: "2026-11-29", title: "Upper", status: "todo", facts: [], comments: [] },
  { id: "wkt_2", date: "2026-11-30", title: "Bench", status: "done", facts: ["28/31 sets logged", "48min"], comments: [{ date: "2026-11-30", who: "athlete", on: "Bench Press", text: "", media: true }] },
] };

test("before connecting, the dashboard explains how", async ({ page }) => {
  await open(page, "coach");
  await page.goto("/coach/dashboard?relay=denied");
  await expect(page.getByRole("button", { name: "Connect Relay" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("didn't allow access");
});

test("the dashboard shows Relay clients, who needs a look first, and opens one", async ({ page }) => {
  await open(page, "coach");
  await seed(page, `db.relay = ${JSON.stringify({ connected: true, snapshot: SNAP, workouts: WORKOUTS })}`);
  await page.goto("/coach/dashboard");
  await expect(page.locator(".relay-client b").first()).toHaveText("Kim"); // nothing scheduled comes first
  await expect(page.getByRole("button", { name: /Done today/ })).toContainText("1/2");
  await page.getByRole("button", { name: /Nothing scheduled/ }).first().click();
  await expect(page.locator(".relay-client")).toHaveCount(1);
  await page.locator(".tile", { hasText: "Clients" }).click();
  await expect(page.locator(".relay-client")).toHaveCount(4);
  const alex = page.locator(".relay-client", { hasText: "Alex" });
  await alex.locator(".relay-head").click();
  await expect(alex).toContainText("Missed");
  await expect(alex).toContainText("28/31 sets logged · 48min");
  await expect(alex).toContainText("watch it in Relay");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SHOT) { await page.screenshot({ path: process.env.SHOT + "/phone.png", fullPage: true }); await page.setViewportSize({ width: 1200, height: 900 }); await page.screenshot({ path: process.env.SHOT + "/desk.png", fullPage: true }); }
});
