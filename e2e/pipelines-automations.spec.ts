import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("from the Sales page the owner adds a Cabinets pipeline and an email series; a new deal there gets its first step", async ({ page }) => {
  const stamp = Date.now();
  const d = page.getByRole("dialog");
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // A Cabinets pipeline, made right on the Sales page; it opens as its own tab.
  await page.goto("/sales");
  await page.getByRole("button", { name: "+ New pipeline" }).click();
  await d.getByLabel("Pipeline name").fill(`Cabinets ${stamp}`);
  // Stages are picked from the built-in list and take its names; a stage can't be picked twice.
  await d.getByLabel("Stage 1", { exact: true }).selectOption({ label: "Estimate Scheduled" });
  await d.getByRole("button", { name: "+ Add stage" }).click();
  await expect(d.getByLabel("Stage 2", { exact: true }).getByRole("option", { name: "Estimate Scheduled" })).toBeDisabled();
  await d.getByLabel("Stage 2", { exact: true }).selectOption({ label: "Proposal Sent" });
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Cabinets ${stamp}` })).toBeVisible();
  await expect(page.getByRole("region", { name: "Proposal Sent" })).toBeVisible();
  await expect(page.getByText("No automations on this board")).toBeVisible();

  // "+ Automation" starts on this pipeline: a task now, an email 3 days later.
  await page.getByRole("button", { name: "+ Automation" }).click();
  await d.getByLabel("Name").fill(`Cabinet nurture ${stamp}`);
  // Every board has a "Proposal Sent"; pick the one under this pipeline's heading.
  const picker = d.getByLabel("When a card enters");
  const ours = await picker.locator(`optgroup[label="Cabinets ${stamp}"] option`, { hasText: "Proposal Sent" }).getAttribute("value");
  await picker.selectOption(ours!);
  await d.getByLabel("Step 1 action").selectOption({ label: "Create a task" });
  await d.getByLabel("Step 1 task title").fill(`Call {first_name} ${stamp}`);
  await d.getByRole("button", { name: "+ Add step" }).click();
  await d.getByLabel("Step 2 action").selectOption({ label: "Email the customer" });
  await d.getByLabel("Step 2 wait", { exact: true }).fill("3");
  await d.getByLabel("Step 2 subject").fill("Your cabinet quote, {first_name}");
  await d.getByLabel("Step 2 email").fill("Any questions about the quote?");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "1 automation on this board" })).toBeVisible();

  await page.getByRole("link", { name: "1 automation on this board" }).click();
  await expect(page.getByText(`When a card enters Proposal Sent on Cabinets ${stamp}:`)).toBeVisible();
  await expect(page.getByText(`Email the customer after 3 days: "Your cabinet quote, {first_name}"`)).toBeVisible();

  // A new deal on the Cabinets tab, straight into Proposal Sent.
  await page.goto("/sales");
  await page.getByRole("navigation", { name: "Pipelines" }).getByRole("link", { name: `Cabinets ${stamp}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Cabinets ${stamp}` })).toBeVisible();
  await page.getByRole("button", { name: "New Lead" }).click();
  await d.getByLabel("Deal name").fill(`Kitchen ${stamp}`);
  await d.getByLabel("Customer name").fill(`Sam ${stamp}`);
  await d.getByRole("combobox", { name: "Stage", exact: true }).selectOption({ label: "Proposal Sent" });
  await d.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Kitchen ${stamp}` })).toBeVisible();
  await expect(page.getByRole("combobox", { name: `Pipeline for Kitchen ${stamp}` })).toHaveValue(/.+/, { timeout: 15_000 });

  // The first step ran right after the request: the task is on the deal.
  const tasksUrl = `${page.url().split("?")[0]}?tab=tasks`;
  await expect(async () => {
    await page.goto(tasksUrl);
    await expect(page.getByText(`Call Sam ${stamp}`).first()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
});
