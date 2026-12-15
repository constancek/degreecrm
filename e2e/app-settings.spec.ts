import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("Bulldog settings: event types, schedule banners, app defaults, team filters and my profile", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/settings?section=calendars");
  const stamp = Date.now();
  const type = `Tile Pick ${stamp}`;

  // A new event type shows up in New Appointment with its colour.
  const types = page.getByRole("region", { name: /event types$/ });
  await types.getByRole("button", { name: "+ New event type" }).click();
  const add = page.getByRole("dialog", { name: "New event type" });
  await add.getByLabel("Name").fill(type);
  await add.getByRole("radio", { name: "Gold" }).check({ force: true });
  await add.getByRole("button", { name: "Save" }).click();
  const row = types.getByRole("listitem").filter({ hasText: type });
  await expect(row).toContainText("Gold");
  const display = page.getByRole("form", { name: /holidays and job schedule$/ });
  await display.getByLabel("Show holidays by default").uncheck();
  await display.getByLabel("Add the job total to the job schedule").check();
  await display.getByRole("button", { name: "Save" }).click();
  await expect(display.getByRole("status")).toHaveText("Saved");
  if (shots) await page.screenshot({ path: `${shots}/calendar-settings.png`, fullPage: true });

  // App defaults.
  await page.goto("/settings?section=app");
  const app = page.getByRole("form", { name: /app defaults$/ });
  await app.getByLabel("Job start time (blank = all day)").fill("08:00");
  await app.getByLabel("Cash App").uncheck();
  await app.getByLabel(/^More contact types/).fill("Realtor");
  await app.getByRole("button", { name: "Save" }).click();
  await expect(app.getByRole("status")).toHaveText("Saved");
  if (shots) await page.screenshot({ path: `${shots}/app-defaults.png`, fullPage: true });

  await page.goto("/appointments?date=2031-07-01");
  await expect(page.getByRole("switch", { name: "Holidays" })).toHaveAttribute("aria-checked", "false");
  await page.getByRole("switch", { name: "Holidays" }).click();
  await expect(page.getByText(/Independence Day/).first()).toBeVisible();
  await page.getByRole("button", { name: /New Appointment/ }).click();
  await page.getByRole("menuitem", { name: type }).click();
  await expect(page.getByRole("dialog").getByRole("radio", { name: "Gold" })).toBeChecked();
  await page.keyboard.press("Escape");

  // The job schedule starts at 8 and shows the job's total.
  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(`Banner ${stamp}`);
  await page.getByLabel("Contract price ($)").fill("4321");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`Banner ${stamp}`);
  await page.goto("/schedule?date=2031-07-01");
  await page.getByRole("button", { name: "+ Add to schedule" }).click();
  const ev = page.getByRole("dialog", { name: "Add to the schedule" });
  await expect(ev.getByLabel("Start time (blank = all day)")).toHaveValue("08:00");
  const option = await ev.getByLabel("Job").locator("option", { hasText: `Banner ${stamp}` }).getAttribute("value");
  await ev.getByLabel("Job").selectOption(option!);
  await ev.getByLabel("First day").fill("2031-07-08");
  await ev.getByLabel("Last day").fill("2031-07-08");
  await ev.getByRole("button", { name: "Save" }).click();
  await expect(page.getByLabel("Tue, Jul 8", { exact: true }).getByRole("link")).toContainText("$4,321");
  expect(await page.getByText("$4,321", { exact: true }).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  if (shots) await page.screenshot({ path: `${shots}/schedule-banner.png`, fullPage: true });

  // My profile: the calendars open on 3 Days.
  await page.getByRole("button", { name: /Owner|owner/ }).last().click();
  await page.getByRole("menuitem", { name: "My profile" }).click();
  const me = page.getByRole("form", { name: "My profile" });
  await me.getByLabel("Email signature").fill("Thanks,\nThe office");
  await me.getByLabel("Calendars open on").selectOption("3day");
  await me.getByRole("button", { name: "Save" }).click();
  await expect(me.getByRole("status")).toHaveText("Saved");
  if (shots) await page.screenshot({ path: `${shots}/my-profile.png`, fullPage: true });
  await page.goto("/appointments");
  await expect(page.getByRole("link", { name: "3 Days" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Month", exact: true }).click();
  await expect(page.getByRole("link", { name: "Month", exact: true })).toHaveAttribute("aria-current", "page");

  // Team filters.
  await page.goto("/settings?section=team");
  await page.getByLabel("Filter by role").selectOption("owner");
  await expect(page.getByRole("listitem").filter({ hasText: "@" })).toHaveCount(1);
  await page.getByLabel("Search people").fill("zzz");
  await expect(page.getByText("Nobody matches.")).toBeVisible();
  await page.getByLabel("Search people").fill("");
  await page.getByLabel("Filter by role").selectOption("");
  if (shots) await page.screenshot({ path: `${shots}/team-list.png`, fullPage: true });

  // Fits a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const s of ["calendars", "app", "profile", "team"]) {
    await page.goto(`/settings?section=${s}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }

  // Back to how other tests expect it.
  await page.goto("/settings?section=profile");
  await me.getByLabel("Email signature").fill("");
  await me.getByLabel("Calendars open on").selectOption("month");
  await me.getByRole("button", { name: "Save" }).click();
  await expect(me.getByRole("status")).toHaveText("Saved");
  await page.goto("/settings?section=app");
  await app.getByLabel("Job start time (blank = all day)").fill("");
  await app.getByLabel("Cash App").check();
  await app.getByRole("button", { name: "Save" }).click();
  await expect(app.getByRole("status")).toHaveText("Saved");
  await page.goto("/settings?section=calendars");
  page.once("dialog", (q) => q.accept());
  await row.getByRole("button", { name: `Delete ${type}` }).click();
  await expect(row).toHaveCount(0);
  await display.getByLabel("Show holidays by default").check();
  await display.getByLabel("Add the job total to the job schedule").uncheck();
  await display.getByRole("button", { name: "Save" }).click();
  await expect(display.getByRole("status")).toHaveText("Saved");
});
