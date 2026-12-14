import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("log crew work and costs on a job, tick off a checklist, record the pay, download the 1099 totals", async ({ page }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  await expect(page.getByRole("heading", { name: "Jobs", exact: true })).toBeVisible();
  const stamp = Date.now();

  await page.goto("/crew/new");
  await page.getByLabel("First name").fill("Pat");
  await page.getByLabel("Last name").fill(`Pay${stamp}`);
  await page.getByLabel("Mobile number").fill(`614${String(stamp).slice(-7)}`);
  await page.getByLabel("Day rate ($)").fill("200");
  await page.getByLabel("Text them the link now").uncheck();
  await page.getByRole("button", { name: "Add crew member" }).click();
  await expect(page.getByRole("heading", { name: "Added" })).toBeVisible();

  await page.goto("/jobs/checklists");
  const form = page.getByRole("form", { name: "New checklist" });
  await form.getByLabel("New checklist name").fill(`Bath ${stamp}`);
  await form.getByLabel("Items, one per line").fill("Demo\nTile");
  await form.getByRole("button", { name: "Add checklist" }).click();
  await expect(page.getByRole("form", { name: `Bath ${stamp}` })).toBeVisible();

  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(`Bath job ${stamp}`);
  await page.getByLabel("Contract price ($)").fill("1000");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { name: `Bath job ${stamp}` })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Job sections" });
  await tabs.getByRole("link", { name: /^Checklist/ }).click();
  await page.getByLabel("Add a saved checklist").selectOption(`Bath ${stamp}`);
  await page.getByLabel("Demo", { exact: true }).check();
  await expect(page.getByText("1 of 2 done")).toBeVisible();
  await page.getByLabel("New checklist item").fill("Call inspector");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("1 of 3 done")).toBeVisible();

  await tabs.getByRole("link", { name: /^Crew work/ }).click();
  await page.getByRole("button", { name: "Log work" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Who").selectOption(`Pat Pay${stamp}`);
  await expect(d.getByLabel("Rate ($)")).toHaveValue("200.00");
  await d.getByLabel("Days").fill("1.5");
  await expect(d.getByText("Total $300.00")).toBeVisible();
  await d.getByRole("button", { name: "Save work" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await tabs.getByRole("link", { name: /^Other costs/ }).click();
  await page.getByRole("button", { name: "Add cost" }).click();
  await d.getByLabel("What for").selectOption("permit");
  await d.getByLabel("Amount ($)").fill("50.25");
  await d.getByRole("button", { name: "Save cost" }).click();
  await expect(page.getByText("$649.75 (65%)")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/job.png`, fullPage: true });

  await page.getByRole("link", { name: "Pay", exact: true }).click();
  const person = page.getByRole("form", { name: `Pay Pat Pay${stamp}` });
  await expect(person.getByText("No W-9 on file yet")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/pay.png`, fullPage: true });
  await person.getByRole("button", { name: "Record $300.00 paid" }).click();
  await expect(person).toHaveCount(0);
  await expect(page.getByRole("row", { name: new RegExp(`Pat Pay${stamp}.*\\$300\\.00.*Not yet.*Missing`) })).toBeVisible();
  const csv = await (await page.request.get(`/pay/totals?year=${(await page.getByRole("heading", { name: /totals for 1099s/ }).textContent())!.slice(0, 4)}`)).text();
  expect(csv).toContain(`Pat Pay${stamp},W-9 MISSING`);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/pay", "/crew", "/jobs/checklists"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test("a tech can't open Pay", async ({ page }) => {
  await login(page, "tech1@example.com");
  expect((await page.request.get("/pay/totals?year=2026")).status()).toBe(403);
  await page.goto("/pay");
  await expect(page).toHaveURL(/\/my-day$/);
});
