import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("recurring job: set it on a job, see the next service, change it back to one time", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog");
  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(`Gutters ${Date.now()}`);
  await page.getByLabel("Status").selectOption("scheduled");
  await page.getByRole("button", { name: "Create job" }).click();
  const repeat = page.getByRole("region", { name: "Repeat" });
  await expect(repeat).toContainText("One time");

  await repeat.getByRole("button", { name: "Edit" }).click();
  const d = page.getByRole("dialog", { name: "Repeat this job" });
  await d.getByLabel("Type").selectOption("recurring");
  await d.getByLabel("Service frequency").selectOption("biweekly");
  await d.getByLabel("First service").fill("2031-03-03");
  await d.getByLabel("Price of each job ($)").fill("180");
  await expect(d).toContainText("Mar 3, 2031, Mar 17, 2031, Mar 31, 2031");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/job-repeat.png` });
  await d.getByRole("button", { name: "Save" }).click();
  await expect(d).toHaveCount(0);
  await expect(repeat).toContainText("Recurring, bi-weekly");
  await expect(repeat).toContainText("Mar 17, 2031");
  await expect(page.getByRole("region", { name: "Job info" })).toContainText("Mar 3, 2031");

  await repeat.getByRole("button", { name: "Edit" }).click();
  await d.getByLabel("Type").selectOption("one_time");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(d).toHaveCount(0);
  await expect(repeat).toContainText("One time");
  await switchCompany(page, "Degree");
});
