import { expect, test } from "@playwright/test";
import { open, seed, switchTo } from "./helpers";

// Monday Nov 30, 10:00 local: a session later today, one last Friday to mark, and one from an unknown email
const SETUP = `
  db.calendly = { connected: true, name: 'Euro', inPersonUrl: 'https://calendly.com/euro/in-person-1-1', virtualUrl: 'https://calendly.com/euro/virtual-1-1' };
  db.settings[cid] = { ...db.settings[cid], tags: ['In person 1:1'] };
  const mk = (id, start, o) => ({ id, email: 'sam@example.com', name: 'Sam', eventName: 'In Person 1:1', startAt: start, endAt: new Date(new Date(start).getTime() + 3600e3).toISOString(), kind: 'in_person', status: 'booked', clientId: cid, location: 'Range Gym', rescheduleUrl: 'https://calendly.com/reschedulings/x', ...o });
  db.bookings = [
    mk('today', new Date(2026, 10, 30, 18, 0).toISOString()),
    mk('friday', new Date(2026, 10, 27, 18, 0).toISOString()),
    mk('stranger', new Date(2026, 11, 2, 9, 0).toISOString(), { clientId: undefined, email: 'sam.work@example.com', name: 'Sam W' }),
  ];`;

test("an in-person client sees today's session and their booking button", async ({ page }) => {
  await open(page, "client");
  await seed(page, SETUP);
  const card = page.locator(".card", { hasText: "Book in person" });
  await expect(card).toContainText("Today · In person");
  await expect(card).toContainText("Range Gym");
  const href = await card.getByRole("link", { name: "Book in person" }).getAttribute("href");
  expect(href).toContain("https://calendly.com/euro/in-person-1-1?name=");
  await expect(card.getByRole("link", { name: "Book a virtual session" })).toHaveCount(0); // not tagged virtual
});

test("coach marks attendance and links a booking from an unknown email", async ({ page }) => {
  await open(page, "client");
  await seed(page, SETUP);
  await switchTo(page, "coach");
  await page.goto("/coach/sessions");
  await expect(page.getByRole("heading", { name: "Not linked to a client" })).toBeVisible();
  const mark = page.locator(".card", { hasText: "Fri, Nov 27" });
  await mark.getByRole("button", { name: "Attended" }).click();
  await expect(mark).toContainText("Attended");
  const stranger = page.locator(".card", { hasText: "sam.work@example.com" });
  await stranger.getByLabel(/Which client is/).selectOption({ index: 1 });
  await stranger.getByRole("button", { name: "Link" }).click();
  await expect(page.getByRole("heading", { name: "Not linked to a client" })).toHaveCount(0);
  const remembered = await page.evaluate(() => { const db = JSON.parse(localStorage.getItem("twe-demo-v1")!); const cid = db.profiles.find((p: any) => p.role === "client").id; return db.settings[cid].bookingEmails; });
  expect(remembered).toEqual(["sam.work@example.com"]);
  await page.goto("/coach/clients");
  await page.locator(".members-cards .card").first().click(); // phone layout: the table is hidden
  await expect(page.locator(".card", { hasText: "Sessions" }).first()).toContainText("1/1 attended");
});
