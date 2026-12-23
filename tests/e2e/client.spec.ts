import { expect, test } from "@playwright/test";
import { open, seed, SUNDAY, switchTo, workoutIds } from "./helpers";

test("mobility check: starting point saved, then shows on Progress", async ({ page }) => {
  await open(page, "client");
  await page.getByRole("link", { name: /starting mobility/ }).click();
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByLabel(/Left foot forward/).fill("9");
  await page.getByLabel(/Right foot forward/).fill("7");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Ankles or toes/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Heels down, holding on/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Supports going down: one more" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /within a hand/ }).click();
  await page.getByRole("button", { name: "See my results" }).click();
  await expect(page.locator(".mtable")).toContainText("9 cm");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Starting point saved")).toBeVisible();
  await page.goto("/progress?lane=range");
  await expect(page.locator(".lanes")).toContainText("Baseline");
  await expect(page.locator(".mtable")).toContainText("9 / 10");
});

test("workout: full-range question, mobility level, finish", async ({ page }) => {
  await open(page, "client");
  const [w1] = (await workoutIds(page)).filter(w => w.week === 1 && w.day === 1);
  await page.goto("/w/" + w1.id);
  await page.getByRole("button", { name: /Start/ }).first().click();
  await page.getByRole("button", { name: "Skip the check-in" }).click();
  const warm = page.locator(".ex.warm", { hasText: "Half-kneeling hip flexor stretch" });
  await expect(warm).toContainText("Level 1 of 3");
  await warm.getByRole("button", { name: "Done?" }).click();
  await warm.getByRole("button", { name: "Easy, in control" }).click();
  const lift = page.locator(".ex:not(.warm)").first();
  const ticks = lift.locator("button.x");
  for (let i = 0; i < await ticks.count(); i++) await ticks.nth(i).click();
  await lift.getByRole("button", { name: "Cut some short" }).click();
  await expect(lift).toContainText("Same weight next time until every rep is full range");
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("button", { name: "Skip feedback" }).click();
  await expect(page.getByText("Workout done")).toBeVisible();
});

test("comeback after 12 days off: lighter, with the welcome-back message", async ({ page }) => {
  await open(page, "client");
  await seed(page, `const w = db.workouts[0]; db.sessions.push({ id: 'old', clientId: cid, workoutId: w.id, date: '2026-11-18', mode: 'normal', blocks: w.blocks, todayChanges: [], logs: {}, pain: [], done: true })`);
  const ws = await workoutIds(page);
  await page.goto("/w/" + ws[1].id);
  await page.getByRole("button", { name: /Start/ }).first().click();
  await page.getByRole("button", { name: "Skip the check-in" }).click();
  await expect(page.getByText("Your strength is still there.")).toBeVisible();
  await expect(page.getByText("12 days off")).toBeVisible();
});

test("weekly check-in: protein days are asked, the coach sees the flags", async ({ page }) => {
  await open(page, "client", SUNDAY);
  await seed(page, `db.checkins = [['2026-11-08', 80.2], ['2026-11-15', 80.0], ['2026-11-22', 80.4]].map(([wk, kg]) => ({ id: 'c' + wk, clientId: cid, weekOf: wk, answers: { weight: kg, proteinDays: 4 }, status: 'reviewed', createdAt: wk + 'T10:00:00Z' })); db.settings[cid] = { ...db.settings[cid], weightGoal: 'lose' }`);
  await page.getByLabel("Body weight in kg").fill("80.1");
  for (const l of ["Sleep", "Energy", "Stress", "Recovery", "Eating on track"]) await page.getByRole("group", { name: l, exact: true }).getByRole("button", { name: "3" }).click();
  await expect(page.locator(".sheet .btn.block")).toHaveText(/Add your protein days/i);
  await expect(page.locator(".sheet")).toContainText("145 g a day");
  await page.getByRole("group", { name: "Days you hit your protein" }).getByRole("button", { name: "2", exact: true }).click();
  await page.getByRole("button", { name: "Send to Euro" }).click();
  await expect(page.getByText("Check-in sent")).toBeVisible();
  await switchTo(page, "coach");
  await page.goto("/coach/checkins");
  const card = page.locator(".card", { hasText: "New" }).first();
  await expect(card).toContainText("Protein 2/7 days");
  await expect(card).toContainText("Weight flat 3 weeks (goal: lose)");
});

test("client can download their data", async ({ page }) => {
  await open(page, "client");
  await page.goto("/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download my data" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^Train With Euro - .+\.json$/);
});

test("half RPE, decimal weights and run times type in as expected", async ({ page }) => {
  await open(page, "client");
  await seed(page, `const w = db.workouts.find(w => w.week === 1 && w.day === 1); w.blocks[w.blocks.length - 1].items.push({ id: 'run1', name: 'Easy Run (Zone 2)', muscles: [], equipment: 'other', sets: 1, reps: '30 min', kind: 'cardio', targetSec: 1800, rpe: 4 })`);
  const [w1] = (await workoutIds(page)).filter(w => w.week === 1 && w.day === 1);
  await page.goto("/w/" + w1.id);
  await page.getByRole("button", { name: /Start/ }).first().click();
  await page.getByRole("button", { name: "Skip the check-in" }).click();
  const weight = page.getByLabel("Set 1 weight").first();
  await weight.click(); await weight.fill("22.5");
  await page.getByLabel("Set 1 RPE").first().fill("7.5");
  await expect(page.getByLabel("Set 1 RPE").first()).toHaveValue("7.5");
  await expect(weight).toHaveValue("22.5");
  await page.getByLabel("time, minutes").fill("31");
  await page.getByLabel("time, seconds").fill("05");
  await page.waitForTimeout(800); // saved after half a second
  const saved = await page.evaluate(() => { const db = JSON.parse(localStorage.getItem("twe-demo-v1")!); const s = db.sessions[0]; return { first: Object.values(s.logs)[0], run: s.logs.run1 }; });
  expect((saved.first as any)[0]).toMatchObject({ weight: 22.5, rpe: 7.5 });
  expect(saved.run[0].sec).toBe(31 * 60 + 5);
});

test("tap a set number: warm-up, drop set, one side, add and remove sets", async ({ page }) => {
  await open(page, "client");
  const [w1] = (await workoutIds(page)).filter(w => w.week === 1 && w.day === 1);
  await page.goto("/w/" + w1.id);
  await page.getByRole("button", { name: /Start/ }).first().click();
  await page.getByRole("button", { name: "Skip the check-in" }).click();
  const ex = page.locator(".ex:not(.warm)").first();
  await ex.getByRole("button", { name: "+ Add set" }).click();
  await ex.getByLabel("Set 4: change set type").selectOption("warmup");
  await expect(ex.locator(".setlab .lab").first()).toHaveText("W"); // warm-ups move to the top
  await ex.getByLabel("Set 3: change set type").selectOption("L");
  await expect(ex.locator(".setlab .lab").nth(3)).toHaveText("3L");
  await ex.getByRole("button", { name: "+ Add set" }).click();
  await ex.getByLabel("Set 4: change set type").selectOption("drop");
  await expect(ex.locator(".setlab .lab").last()).toHaveText("D");
  await ex.getByLabel("Drop set set: change set type").selectOption("remove");
  await expect(ex.locator(".setlab .lab")).toHaveCount(4); // W, 1, 2, 3
  // ticking the warm-up doesn't count toward 0/3
  await ex.getByRole("button", { name: /^Warm-up set: tap for done/ }).click();
  await expect(ex.locator(".exprog")).toHaveText("0/3");
});

test("runs: add a warm-up and a cool-down", async ({ page }) => {
  await open(page, "client");
  await seed(page, `const w = db.workouts.find(w => w.week === 1 && w.day === 1); w.blocks.unshift({ title: 'Speed', items: [{ id: 'rep4', name: '400 m Repeats', muscles: [], equipment: 'other', sets: 4, reps: '400m', kind: 'cardio', targetM: 400, targetSec: 95, rpe: 8 }] })`);
  const [w1] = (await workoutIds(page)).filter(w => w.week === 1 && w.day === 1);
  await page.goto("/w/" + w1.id);
  await page.getByRole("button", { name: /Start/ }).first().click();
  await page.getByRole("button", { name: "Skip the check-in" }).click();
  const ex = page.locator(".ex", { hasText: "400 m Repeats" });
  await ex.getByRole("button", { name: "+ Warm-up" }).click();
  await ex.getByRole("button", { name: "+ Cool-down" }).click();
  await expect(ex.locator(".setlab .lab")).toHaveText(["W", "1", "2", "3", "4", "CD"]);
  await ex.getByLabel("Warm-up time, minutes").fill("10");
  await ex.getByLabel("Rep 1 time, minutes").fill("1");
  await ex.getByLabel("Rep 1 time, seconds").fill("35");
  await expect(ex).toContainText("1/4 reps");
  await expect(ex).toContainText("plus 10:00 warm-up / cool-down");
});

test("home: this week's count and the next workout come first; tabs get around and hide during a workout", async ({ page }, info) => {
  await open(page, "client");
  const wk1 = (await workoutIds(page)).filter(w => w.week === 1);
  await expect(page.getByText(/of \d workouts done this week/)).toBeVisible();
  const next = await page.locator(".card.dark").first().boundingBox();
  const slim = await page.locator(".slim").boundingBox();
  expect(next!.y).toBeLessThan(slim!.y);
  await page.screenshot({ path: info.outputPath("home.png") });
  await page.getByRole("button", { name: /Remind me about the mobility check/ }).click();
  await expect(page.locator(".slim")).toHaveCount(0);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Progress" }).click();
  await expect(page.getByRole("heading", { name: "Progress" })).toBeVisible();
  await nav.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/settings/);
  await nav.getByRole("link", { name: "Today" }).click();
  await page.goto("/w/" + wk1[0].id);
  await expect(page.getByRole("button", { name: /Start/ }).first()).toBeVisible();
  await expect(nav).toHaveCount(0);
});

test("check-in remembers last time; finishing shows time, weight, records and a picture to share", async ({ page }, info) => {
  await open(page, "client");
  await seed(page, `const w = db.workouts.find(x => x.week === 1 && x.day === 1); const nx = db.workouts.find(x => x.week === 2 && x.day === 1);
    const lift = w.blocks.flatMap(b => b.items).find(i => !i.warmup && i.kind !== 'cardio');
    db.sessions.push({ id: 'old', clientId: cid, workoutId: w.id, date: '2026-11-28', mode: 'normal', blocks: w.blocks, todayChanges: [], pain: [], done: true,
      readiness: { sleep: 4, energy: 5, soreness: 1, minutes: 20, location: 'home', pain: [] }, logs: { [lift.id]: [{ weight: 10, reps: 5, done: true }] } });`);
  const w2 = (await workoutIds(page)).find(w => w.week === 2 && w.day === 1)!;
  await page.goto("/w/" + w2.id);
  await page.getByRole("button", { name: /Start/ }).first().click();
  await expect(page.getByText("Filled in from Saturday")).toBeVisible();
  await expect(page.getByRole("group", { name: "Sleep last night" }).getByRole("button", { name: "4" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("at home")).toBeVisible();
  await page.getByRole("button", { name: "Change" }).click();
  await page.getByRole("button", { name: "Gym", exact: true }).click();
  await page.screenshot({ path: info.outputPath("checkin-open.png"), fullPage: true });
  await page.getByRole("button", { name: "Start workout" }).click();
  const lift = page.locator(".ex:not(.warm)").first();
  const ticks = lift.locator("button.x");
  for (let i = 0; i < await ticks.count(); i++) await ticks.nth(i).click();
  await page.clock.setFixedTime(new Date("2026-11-30T10:52:00"));
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.getByRole("button", { name: "Skip feedback" }).click();
  await expect(page.locator(".cut")).toBeVisible(); // the sword cut plays, then gets out of the way
  await expect(page.locator(".cut")).toHaveCount(0);
  await expect(page.locator(".donecard")).toContainText("52minutes");
  await expect(page.locator(".donecard")).toContainText("kg lifted");
  await expect(page.locator(".card.pr")).toBeVisible();
  await expect(page.getByAltText("Your workout card")).toBeVisible();
  await page.screenshot({ path: info.outputPath("done.png"), fullPage: true });
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await (await dl).saveAs(info.outputPath("card.png"));
  // still there when they come back to it
  await page.reload();
  await expect(page.locator(".donecard")).toContainText("52minutes");
  await expect(page.locator(".cut")).toHaveCount(0); // only right after finishing
  await expect(page.locator(".card.pr")).toBeVisible();
});

test("less motion: no sword cut", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "client");
  await page.goto("/w/" + (await workoutIds(page))[0].id);
  await page.getByRole("button", { name: /Start/ }).first().click();
  await page.getByRole("button", { name: "Skip the check-in" }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("button", { name: "Skip feedback" }).click();
  await expect(page.getByText("Workout done")).toBeVisible();
  await expect(page.locator(".cut")).toHaveCount(0);
});
