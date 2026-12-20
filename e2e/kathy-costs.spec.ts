import { expect, test, type Page } from "@playwright/test";
import { login, switchCompany } from "./helpers";

// Connecting Bulldog to Admin Kathy (stand-in client with MOCK_INTEGRATIONS=1) turns job costs over to Kathy.
const disconnect = async (page: Page) => {
  await page.goto("/settings?section=connections");
  const off = page.locator("#books li").filter({ hasText: "Bulldog" }).getByRole("button", { name: "Disconnect" });
  if (await off.count()) {
    await off.click();
    await expect(page.getByLabel(/Admin Kathy key for Bulldog/)).toBeVisible();
  }
};

test.afterEach(async ({ page }) => disconnect(page));

test("with Admin Kathy connected, a job's costs come from Kathy", async ({ page }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();

  await page.goto("/settings?section=connections");
  await page.getByLabel(/Admin Kathy key for Bulldog/).fill("kathy_e2e");
  await page.locator("#books li").filter({ hasText: "Bulldog" }).getByRole("button", { name: "Connect" }).click();
  await expect(page.locator("#books li").filter({ hasText: "Bulldog" }).getByText(/Sending to Test company/)).toBeVisible();

  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(`Kathy job ${stamp}`);
  await page.getByLabel("Contract price ($)").fill("1000");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { name: `Kathy job ${stamp}` })).toBeVisible();
  await expect(page.getByText("Materials (Kathy)")).toBeVisible();
  await expect(page.getByText(/Costs come from Admin Kathy \(not read yet\)/)).toBeVisible();

  const tabs = page.getByRole("navigation", { name: "Job sections" });
  await tabs.getByRole("link", { name: /^Costs from Kathy \(0\)/ }).click();
  const card = page.getByRole("region", { name: "Costs from Kathy" });
  await expect(card.getByText("No costs on this job in Kathy yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add cost" })).toHaveCount(0);
  await card.getByRole("button", { name: "Get costs from Kathy now" }).click();
  await expect(card.getByRole("status")).toHaveText("Kathy has 0 costs on this job.");
  await expect(card.getByText(/Last read/)).toBeVisible();

  await tabs.getByRole("link", { name: /^Crew work/ }).click();
  await expect(page.getByText(/isn't counted in the job's costs/)).toBeVisible();
});
