import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("Bulldog sales pipeline: new lead, appointment, estimate, won into a job", async ({ page }) => {
  const stamp = Date.now();
  const title = `Basement ${stamp}`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sales pipeline" }).click();
  await expect(page.getByRole("heading", { name: "Sales Pipeline" })).toBeVisible();

  await page.getByRole("button", { name: "New Lead" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Deal name").fill(title);
  await d.getByLabel("Customer name").fill(`Robin ${stamp}`);
  await d.getByLabel("Street").fill("8 Sample Ct");
  await d.getByLabel("Lead source").fill("Thumbtack");
  await d.getByLabel("Expected value ($)").fill("12000");
  await d.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByTestId("deal-stage")).toHaveText("Cold Leads");

  // The estimate visit, saved here only.
  await page.getByRole("button", { name: "New Appt" }).click();
  await d.getByLabel("Date").fill("2027-01-12");
  await d.getByLabel("Time").fill("14:30");
  await d.getByRole("button", { name: "Save appointment" }).click();
  await expect(page.getByText("Tue, Jan 12, 2027, 2:30 PM")).toBeVisible();
  await expect(page.getByTestId("deal-stage")).toHaveText("Estimate Scheduled");

  await page.goto("/sales");
  const card = page.getByRole("region", { name: "Estimate Scheduled" }).getByRole("article").filter({ hasText: title });
  await expect(card).toContainText("Tue, Jan 12");
  await expect(card).toContainText("Thumbtack");
  await expect(card).toContainText("$12,000.00");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sales-pipeline.png` });
  await card.getByRole("combobox", { name: `Move ${title}` }).selectOption("on_hold");
  await expect(page.getByRole("region", { name: "On Hold" }).getByRole("article").filter({ hasText: title })).toBeVisible();

  // Create proposal: a draft proposal on an Estimating job linked to the deal, kept off the jobs board.
  await page.getByRole("region", { name: "On Hold" }).getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("link", { name: /^Job BRG-\d+$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.locator("h1 + span").first()).toHaveText("Estimating");
  await expect(page.getByText("From the deal")).toBeVisible();
  await page.goto("/jobs/board");
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);

  // Won: the estimate becomes the scheduled job.
  await page.goto("/sales");
  await page.getByRole("link", { name: title }).click();
  await page.getByRole("navigation", { name: "Deal sections" }).getByRole("link", { name: /^Proposals/ }).click();
  await expect(page.getByText(/^BRG-\d+ · /)).toBeVisible();
  await expect(page.getByRole("region", { name: /^Proposal BRG-P-/ })).toContainText("Draft");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sales-deal.png`, fullPage: true });
  page.once("dialog", (x) => x.accept());
  await page.getByRole("button", { name: "Won: make it a job" }).click();
  await expect(page.locator("h1 + span").first()).toHaveText("Scheduled");
  await page.goto("/sales");
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
  await page.goto("/jobs/board");
  await expect(page.getByRole("region", { name: "Project Accepted" }).getByRole("link", { name: title })).toBeVisible();

  // Degree has no sales pipeline of this kind.
  await switchCompany(page, "Degree", "/sales");
  await expect(page).toHaveURL(/\/pipeline$/);
});
