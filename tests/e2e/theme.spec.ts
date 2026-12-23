import { expect, test, type Page } from "@playwright/test";
import { open, switchTo } from "./helpers";

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);

/** Text on the page that's hard to read: contrast under 4:1 against the nearest solid background. */
const faint = (page: Page) => page.evaluate(() => {
  const rgb = (c: string) => { const m = c.match(/[\d.]+/g)!.map(Number); return c.startsWith("color(") ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1]; };
  const lum = (c: number[]) => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const over = (a: number[], b: number[]) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const bg = (el: Element | null): number[] => { if (!el) return [255, 255, 255, 1]; const c = rgb(getComputedStyle(el).backgroundColor); return c[3] === 1 ? c : over(c, bg(el.parentElement)); };
  const bad = new Set<string>();
  for (const el of document.querySelectorAll<HTMLElement>("#root *")) {
    const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent!.trim()).join("") || (el as HTMLInputElement).value || "";
    if (!text || el.closest("svg, option, :disabled") || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const back = bg(el), a = lum(over(rgb(getComputedStyle(el).color), back)), b = lum(back);
    if ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) < 4) bad.add(`${el.tagName}.${el.className}: ${text.slice(0, 40)}`);
  }
  return [...bad];
});

test("the coach's side is dark until switched, and remembers it; clients stay light", async ({ page }) => {
  await open(page, "coach");
  expect(await theme(page)).toBe("dark");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("button", { name: "Light mode" }).click();
  expect(await theme(page)).toBe("light");
  await page.reload();
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("button", { name: "Dark mode" }).click();
  await switchTo(page, "client");
  await expect(page.locator("header.top")).toBeVisible();
  expect(await theme(page)).toBe("light");
});

for (const mode of ["dark", "light"]) test(`every coach page is readable in ${mode} mode`, async ({ page }) => {
  await open(page, "coach");
  await expect(page.locator(".shell")).toBeVisible();
  await page.evaluate(m => localStorage.setItem("twe-theme", m), mode);
  const client = await page.evaluate(() => JSON.parse(localStorage.getItem("twe-demo-v1")!).profiles.find((p: any) => p.role === "client").id);
  await page.setViewportSize({ width: 1280, height: 900 });
  const bad: Record<string, string[]> = {};
  for (const path of ["/", ...["dashboard", "review", "clients", "form", "checkins", "sessions", "library", "programs", "photos", "log", "problems", "settings"].map(t => "/coach/" + t), "/client/" + client]) {
    await page.goto(path);
    await expect(page.locator("main.wrap h1, main.wrap h2").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    const f = await faint(page);
    if (f.length) bad[path] = f;
  }
  expect(bad).toEqual({});
});
