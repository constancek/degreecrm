import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("Bulldog appointments and work orders lists", async ({ page }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // An approved proposal gives a scheduled job: it shows under Work orders as not scheduled yet.
  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Quinn ${stamp}`);
  await d.getByLabel("Project name").fill(`Porch ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Rebuild steps");
  await page.getByRole("dialog").getByLabel("Price ($)").fill("2500");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by Quinn/ })).toBeVisible();

  await page.getByRole("link", { name: "Work orders", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Work orders" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: `Porch ${stamp}` });
  await expect(row.getByRole("link", { name: "Not scheduled" })).toBeVisible();
  await row.getByRole("link", { name: `Work order for Porch ${stamp}` }).click();
  await expect(page.getByText("Rebuild steps")).toBeVisible();

  // A deal with an estimate visit shows on Appointments (coming up), not under the past ones.
  await page.goto("/sales?new=1");
  const lead = page.getByRole("dialog");
  await lead.getByLabel("Deal name").fill(`Patio ${stamp}`);
  await lead.getByLabel("Customer name").fill(`Reese ${stamp}`);
  await lead.getByLabel("Street").fill("9 Sample Ct");
  await lead.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Patio ${stamp}` })).toBeVisible();
  await page.getByRole("button", { name: "New Appt" }).click();
  await lead.getByLabel("Date").fill("2031-03-04");
  await lead.getByLabel("Time").fill("10:15");
  await lead.getByRole("button", { name: "Save appointment" }).click();
  await expect(page.getByTestId("deal-stage")).toHaveText("Estimate Scheduled");

  await page.getByRole("link", { name: "Appointments", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Appointments" })).toBeVisible();
  const day = page.getByRole("region", { name: "Tuesday, March 4" });
  await expect(day.getByRole("link", { name: `Patio ${stamp}` })).toBeVisible();
  await expect(day.getByText("10:15 AM")).toBeVisible();
  await page.getByRole("link", { name: "Past 60 days" }).click();
  await expect(page).toHaveURL(/show=past/);
  await expect(page.getByRole("link", { name: `Patio ${stamp}` })).toHaveCount(0);

  // Owner: job costing lists the sold job with its price.
  await page.getByRole("link", { name: "Job costing", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Job costing" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: `Porch ${stamp}` })).toContainText("$2,500");
});

test("Purchase orders -> By vendor opens the vendor totals", async ({ page }) => {
  await login(page);
  await page.goto("/purchase-orders");
  await page.getByRole("link", { name: "By vendor" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Vendors" })).toBeVisible();
  await expect(page.getByText(/What .+ has spent with each vendor/)).toBeVisible();
});
