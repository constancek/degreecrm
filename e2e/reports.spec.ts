import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const shots = process.env.SHOTS;

test("reports for both companies, with dates and downloads", async ({ page }) => {
  await login(page);
  await page.getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("heading", { name: "Degree reports" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/reports-degree.png`, fullPage: true });

  // A finished, partly paid Bulldog job shows up with its money.
  const name = `Report bath ${Date.now()}`;
  await page.getByRole("button", { name: "Bulldog" }).click();
  await expect(page.getByRole("link", { name: "Invoices" })).toBeVisible();
  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(name);
  await page.getByLabel("Status").selectOption("completed");
  await page.getByLabel(/Contract/).fill("8000");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("heading", { name: "Bulldog reports" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("$8,000");
  await expect(page.getByRole("heading", { name: "Sales" })).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/reports-bulldog.png`, fullPage: true });

  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("region", { name: "Finished jobs" }).getByRole("link", { name: "Download" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^Bulldog jobs .*\.csv$/);

  await page.getByRole("link", { name: "Last year" }).click();
  await expect(page.getByText("No jobs were finished in these dates.")).toBeVisible();
  await page.getByLabel("From").fill("2026-01-05");
  await page.getByLabel("To", { exact: true }).fill("2026-01-06");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByText("Jan 5")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/reports");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (shots) await page.screenshot({ path: `${shots}/reports-phone.png` });
});
