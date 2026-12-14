import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("the owner adds a pipeline and an automation; a new deal in that stage gets its task", async ({ page }) => {
  const stamp = Date.now();
  const d = page.getByRole("dialog");
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  // A Roofing pipeline with two stages.
  await page.goto("/settings?section=pipelines");
  const pipes = page.getByRole("region", { name: "Bulldog Remodel Group pipelines" });
  await pipes.getByRole("button", { name: "+ New pipeline" }).click();
  await d.getByLabel("Pipeline name").fill(`Roofing ${stamp}`);
  await d.getByLabel("Stage 1 name").fill(`Inspect ${stamp}`);
  await d.getByRole("button", { name: "+ Add stage" }).click();
  await d.getByLabel("Stage 2 name").fill(`Quote ${stamp}`);
  await d.getByLabel("Stage 2 counts as").selectOption({ label: "Proposal Sent" });
  await d.getByRole("button", { name: "Save" }).click();
  await expect(pipes.getByText(`Inspect ${stamp} (Cold Leads) → Quote ${stamp} (Proposal Sent)`)).toBeVisible();

  // When a card enters "Quote": make a task.
  await page.goto("/settings?section=automations");
  const autos = page.getByRole("region", { name: "Bulldog Remodel Group automations" });
  await autos.getByRole("button", { name: "+ New automation" }).click();
  await d.getByLabel("Name").fill(`Quote follow-up ${stamp}`);
  await d.getByLabel("When a card enters").selectOption({ label: `Quote ${stamp}` });
  await d.getByLabel("Step 1 action").selectOption({ label: "Create a task" });
  await d.getByLabel("Step 1 task title").fill(`Call {first_name} ${stamp}`);
  await d.getByRole("button", { name: "Save" }).click();
  await expect(autos.getByText(`When a card enters Quote ${stamp} on Roofing ${stamp}:`)).toBeVisible();
  await expect(autos.getByText(`Create a task right away: "Call {first_name} ${stamp}"`)).toBeVisible();

  // The Sales page has a Roofing tab; a new deal there, straight into Quote.
  await switchCompany(page, "Bulldog", "/home");
  await page.goto("/sales");
  await page.getByRole("navigation", { name: "Pipelines" }).getByRole("link", { name: `Roofing ${stamp}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Roofing ${stamp}` })).toBeVisible();
  await expect(page.getByRole("region", { name: `Quote ${stamp}` })).toBeVisible();
  await page.getByRole("button", { name: "New Lead" }).click();
  await d.getByLabel("Deal name").fill(`Roof ${stamp}`);
  await d.getByLabel("Customer name").fill(`Sam ${stamp}`);
  await d.getByRole("combobox", { name: "Stage", exact: true }).selectOption({ label: `Quote ${stamp}` });
  await d.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Roof ${stamp}` })).toBeVisible();
  await expect(page.getByRole("combobox", { name: `Move Roof ${stamp}` })).toHaveValue(/^c:/);
  await expect(page.getByRole("combobox", { name: `Pipeline for Roof ${stamp}` })).toHaveValue(/.+/);

  // The automation ran right after the request: the task is on the deal.
  const tasksUrl = `${page.url().split("?")[0]}?tab=tasks`;
  await expect(async () => {
    await page.goto(tasksUrl);
    await expect(page.getByText(`Call Sam ${stamp}`).first()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
});
