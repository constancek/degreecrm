import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("Bulldog calendars: the owner adds one, appointments go on it, and a double booking warns before saving", async ({ page }) => {
  const stamp = Date.now();
  const d = page.getByRole("dialog");
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  await page.goto("/settings?section=calendars");
  const box = page.getByRole("region", { name: "Bulldog Remodel Group calendars" });
  await box.getByRole("button", { name: "+ New calendar" }).click();
  await d.getByLabel("Name").fill(`Sales ${stamp}`);
  await d.getByLabel("Colour").selectOption("red");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(box.getByText(`Sales ${stamp}`, { exact: true })).toBeVisible();

  // Two deals, same salesperson (the signed-in owner, picked by default), same time.
  await switchCompany(page, "Bulldog", "/home");
  for (const n of [1, 2]) {
    await page.goto("/sales");
    await page.getByRole("button", { name: "New Lead" }).click();
    await d.getByLabel("Deal name").fill(`Patio ${n} ${stamp}`);
    await d.getByLabel("Customer name").fill(`Jo ${n} ${stamp}`);
    await d.getByRole("button", { name: "Add lead" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `Patio ${n} ${stamp}` })).toBeVisible();
    await page.getByRole("button", { name: "New Appt" }).click();
    await d.getByLabel("Date").fill("2029-05-08");
    await d.getByLabel("Time").fill(n === 1 ? "10:00" : "10:30");
    await d.getByLabel("Calendar").selectOption({ label: `Sales ${stamp}` });
    await d.getByRole("button", { name: "Save appointment" }).click();
    if (n === 1) await expect(page.getByTestId("deal-stage")).toHaveText("Estimate Scheduled");
  }

  // The second one warns and names the first; saving anyway keeps both.
  const warning = d.getByRole("alert", { name: "Conflicts" });
  await expect(warning).toContainText(`Patio 1 ${stamp} (Jo 1 ${stamp})`);
  await d.getByRole("button", { name: "Save anyway" }).click();
  await expect(page.getByTestId("deal-stage")).toHaveText("Estimate Scheduled");
  await expect(page.getByText("Tue, May 8, 2029, 10:30 AM")).toBeVisible();

  // Both show on the Job Schedule; switching the calendar off hides them.
  await page.goto("/schedule?date=2029-05-08");
  await expect(page.getByText(`Jo 1 ${stamp}`)).toBeVisible();
  await expect(page.getByText(`Jo 2 ${stamp}`)).toBeVisible();
  await page.getByRole("navigation", { name: "Calendars" }).getByRole("switch", { name: `Sales ${stamp}` }).click();
  await expect(page).toHaveURL(/off=/);
  await expect(page.getByText(`Jo 1 ${stamp}`)).toHaveCount(0);
});
