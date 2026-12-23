import { expect, test, type Page } from "@playwright/test";
import { open } from "./helpers";

/** A real JPEG, bigger than the app keeps, drawn in the browser */
async function jpeg(page: Page, color: string) {
  const b64 = await page.evaluate(c => { const x = document.createElement("canvas"); x.width = 1500; x.height = 2000; const g = x.getContext("2d")!; g.fillStyle = c; g.fillRect(0, 0, 1500, 2000); return x.toDataURL("image/jpeg").split(",")[1]; }, color);
  return { name: "p.jpg", mimeType: "image/jpeg", buffer: Buffer.from(b64, "base64") };
}
const files = (page: Page) => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("twe-demo-v1")!).photos.files).length);

test("a folder: two sets, who's due, compare, delete", async ({ page }) => {
  page.on("dialog", d => d.accept());
  await open(page, "coach"); // Mon Nov 30 2026
  await page.goto("/coach/dashboard");
  await page.getByRole("link", { name: /Progress photos.*Add your first client/ }).click();
  await page.getByLabel("New client name").fill("Sam Demo");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.locator(".photo-folder")).toContainText("Due today");
  await page.locator(".photo-folder").click();

  const fresh = page.getByRole("region", { name: "New set" });
  await fresh.getByLabel("Choose front photo").setInputFiles(await jpeg(page, "#a33"));
  await fresh.getByLabel("Choose side photo").setInputFiles(await jpeg(page, "#3a3"));
  await fresh.getByLabel("Date taken").fill("2026-11-01");
  await fresh.getByRole("button", { name: "Save set" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Next set is due Nov 29, 2026" })).toBeVisible();
  await expect(page.getByText("Overdue 1 day")).toBeVisible();

  await fresh.getByLabel("Choose front photo").setInputFiles(await jpeg(page, "#33a"));
  await fresh.getByRole("button", { name: "Save set" }).click();
  await expect(page.getByText("In 28 days")).toBeVisible();
  const cmp = page.getByRole("region", { name: "Compare" });
  await expect(cmp.locator("img")).toHaveCount(2);
  await cmp.getByRole("button", { name: "Side" }).click();
  await expect(cmp).toContainText("No side photo");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/folder.png", fullPage: true });

  // changing a date saves once you leave the box; a date that's taken is refused and put back
  const first = page.getByRole("article", { name: "Set from Nov 1, 2026" }).getByLabel("Date of this set");
  await first.fill("2026-11-30"); await first.blur();
  await expect(page.getByRole("alert")).toContainText("already a set on that date");
  await expect(first).toHaveValue("2026-11-01");

  // same date again replaces the photo and removes the old file
  await fresh.getByLabel("Choose front photo").setInputFiles(await jpeg(page, "#777"));
  await fresh.getByRole("button", { name: "Save set" }).click();
  await expect(fresh.getByText("Add front")).toBeVisible();
  await expect.poll(() => files(page)).toBe(3);

  await page.getByRole("button", { name: /All clients/ }).click();
  await expect(page.locator(".photo-folder img")).toHaveCount(0); // hidden until asked
  await page.getByRole("button", { name: "Show photos" }).click();
  await expect(page.locator(".photo-folder img")).toHaveCount(1);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/board.png", fullPage: true });

  await page.locator(".photo-folder").click();
  await page.getByRole("button", { name: "Delete front photo, Nov 30, 2026" }).click();
  await expect(page.getByText("Overdue 1 day")).toBeVisible();
  await page.getByRole("button", { name: "Delete folder" }).click();
  await expect(page.getByText("No clients yet")).toBeVisible();
  expect(await files(page)).toBe(0);
});
