import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("jobs list: filters and a preset shared with the board, columns and a saved view, sorting, CSV, work dates, archive and re-open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();
  const titles = [`Alder ${stamp}`, `Birch ${stamp}`];
  for (const t of titles) {
    await page.goto("/jobs/new");
    await page.getByLabel("Job name").fill(t);
    await page.getByLabel("Status").selectOption("scheduled");
    await page.getByRole("button", { name: "Create job" }).click();
    await expect(page.getByRole("heading", { level: 1, name: t })).toBeVisible();
  }
  // The second one starts: the day is stamped and can be corrected.
  await page.getByRole("combobox", { name: `Move ${titles[1]}` }).selectOption("in_progress");
  await page.getByRole("button", { name: "Edit work dates" }).click();
  const wd = page.getByRole("dialog", { name: "Work dates" });
  await wd.getByLabel("Work started").fill("2026-03-02");
  await wd.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("region", { name: "Job info" })).toContainText(/Work started\s*Mar 2/);

  // Search, then sort by job.
  await page.goto("/jobs");
  const filters = page.getByRole("form", { name: "Filter jobs" });
  await filters.getByLabel("Search").fill(String(stamp));
  await filters.getByRole("button", { name: "Go" }).click();
  await expect(page).toHaveURL(/q=/);
  const table = page.getByRole("form", { name: "Jobs", exact: true }).getByRole("table");
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  if (shots) await page.screenshot({ path: `${shots}/jobs-list.png` });
  await table.getByRole("link", { name: "Job", exact: true }).click();
  await expect(rows.first()).toContainText(titles[0]!);
  await table.getByRole("link", { name: /^Job ▲$/ }).click();
  await expect(rows.first()).toContainText(titles[1]!);
  await expect(rows.first()).toContainText("Mar 2");

  // Columns: hide Email, save the view.
  await expect(table.getByRole("columnheader", { name: "Email" })).toBeVisible();
  await page.getByRole("button", { name: "Manage columns" }).click();
  const m = page.getByRole("dialog", { name: "Manage columns" });
  await m.getByRole("checkbox", { name: "Email" }).uncheck();
  if (shots) await page.screenshot({ path: `${shots}/jobs-columns.png` });
  await m.getByLabel("View name").fill(`No email ${stamp}`);
  await m.getByRole("button", { name: "Save view" }).click();
  await expect(page).toHaveURL(/\/jobs\?.*view=/);
  await expect(table.getByRole("columnheader", { name: "Email" })).toHaveCount(0);

  // CSV has the columns on screen.
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export CSV" }).click()]);
  const text = readFileSync((await csv.path())!, "utf8");
  expect(text).toContain("Job stage");
  expect(text).not.toContain("Email");
  expect(text).toContain(titles[0]!);

  // A preset saved here works on the board too.
  await page.getByText("Save these filters as a preset").click();
  await page.getByRole("form", { name: "Save preset" }).getByLabel("Preset name").fill(`Trees ${stamp}`);
  await page.getByRole("button", { name: "Save preset" }).click();
  await expect(page).toHaveURL(/\/jobs\?preset=/);
  await page.goto("/jobs/board");
  await page.getByLabel("Filter preset").selectOption({ label: `Trees ${stamp}` });
  await expect(page).toHaveURL(/\/jobs\/board\?preset=/);
  await expect(page.getByRole("article")).toHaveCount(2);

  // Archive one: off the list and board; Show archived brings it back to re-open.
  await page.goto(`/jobs?q=${stamp}`);
  await page.getByRole("checkbox", { name: `Select ${titles[0]}` }).check();
  await page.getByText("Bulk actions").click();
  await page.getByRole("button", { name: "Archive selected" }).click();
  await expect(rows).toHaveCount(1);
  await filters.getByLabel("Show archived").check();
  await filters.getByRole("button", { name: "Go" }).click();
  await expect(rows).toHaveCount(2);
  await rows.filter({ hasText: titles[0]! }).getByRole("button", { name: "Re-open" }).click();
  await expect(page.getByRole("button", { name: "Re-open" })).toHaveCount(0);
  await page.goto(`/jobs?q=${stamp}`);
  await expect(rows).toHaveCount(2);
  await switchCompany(page, "Degree");
});
