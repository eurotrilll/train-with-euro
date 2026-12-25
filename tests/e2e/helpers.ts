import type { Page } from "@playwright/test";

/** A Monday morning, so the Sunday check-in doesn't pop up unless a test wants it. */
export const MONDAY = new Date("2026-11-30T10:00:00");
export const SUNDAY = new Date("2026-11-29T10:00:00");

/** Fresh demo data, signed in as the client or the coach. */
export async function open(page: Page, as: "client" | "coach", now = MONDAY) {
  await page.clock.setFixedTime(now);
  await page.goto("/coach");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("twe-opening", "never"); }); // no opening animation; opening.spec.ts covers it
  await page.reload();
  await page.getByText(as === "client" ? "Open as client" : "Open as coach").click();
}

/** Change the demo database directly (to set up a situation quickly). */
export async function seed(page: Page, fn: string) {
  await page.evaluate(`(() => { const db = JSON.parse(localStorage.getItem('twe-demo-v1')); const cid = db.profiles.find(p => p.role === 'client').id; ${fn}; localStorage.setItem('twe-demo-v1', JSON.stringify(db)); })()`);
  await page.reload();
}

export async function switchTo(page: Page, as: "client" | "coach") {
  await page.evaluate(() => { const db = JSON.parse(localStorage.getItem("twe-demo-v1")!); db.me = null; localStorage.setItem("twe-demo-v1", JSON.stringify(db)); });
  await page.goto("/coach");
  await page.getByText(as === "client" ? "Open as client" : "Open as coach").click();
}

export const workoutIds = (page: Page) => page.evaluate(() =>
  JSON.parse(localStorage.getItem("twe-demo-v1")!).workouts.map((w: any) => ({ id: w.id, week: w.week, day: w.day })) as { id: string; week: number; day: number }[]);
