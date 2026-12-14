import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const shots = process.env.SHOTS;

test("Degree calendar: add a non-job event, see it on the calendar, edit and delete it", async ({ page }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  await page.goto("/calendar?view=week&date=2026-12-16");
  await page.getByRole("link", { name: "+ New event" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New event" })).toBeVisible();
  await page.getByLabel("Name").fill(`Safety training ${stamp}`);
  await page.getByLabel("Date").fill("2026-12-16");
  await page.getByLabel("Starts").fill("07:30");
  await page.getByLabel("Ends").fill("09:00");
  await page.getByLabel("Location (optional)").fill("Shop");
  await page.getByRole("button", { name: "Save event" }).click();

  await expect(page).toHaveURL(/\/calendar\?date=2026-12-16/);
  const block = page.getByRole("link", { name: new RegExp(`Safety training ${stamp}`) }).first();
  await expect(block).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/calendar-event.png`, fullPage: true });

  // "Other events" filter keeps it; "Job visits" hides it.
  await page.getByLabel("Event type").selectOption("job");
  await expect(page.getByRole("link", { name: new RegExp(`Safety training ${stamp}`) })).toHaveCount(0);
  await page.getByLabel("Event type").selectOption("event");
  await expect(page.getByRole("link", { name: new RegExp(`Safety training ${stamp}`) }).first()).toBeVisible();

  await page.getByRole("link", { name: new RegExp(`Safety training ${stamp}`) }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit event" })).toBeVisible();
  await expect(page.getByLabel("Starts")).toHaveValue("07:30");
  await page.getByLabel("Name").fill(`Team meeting ${stamp}`);
  await page.getByRole("button", { name: "Save event" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`Team meeting ${stamp}`) }).first()).toBeVisible();

  await page.getByRole("link", { name: new RegExp(`Team meeting ${stamp}`) }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit event" })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete event" }).click();
  await expect(page).toHaveURL(/\/calendar\?date=2026-12-16/);
  await expect(page.getByRole("link", { name: new RegExp(`Team meeting ${stamp}`) })).toHaveCount(0);
});
