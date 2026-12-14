import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("Bulldog job template: save job details with a checklist, start a new job from it", async ({ page }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();

  await page.goto("/jobs/checklists");
  const form = page.getByRole("form", { name: "New checklist" });
  await form.getByLabel("New checklist name").fill(`Deck ${stamp}`);
  await form.getByLabel("Items, one per line").fill("Footings\nFraming\nRailings");
  await form.getByText("For new jobs (optional)").click();
  await form.getByLabel("Job name").fill(`Deck build ${stamp}`);
  await form.getByLabel("Materials budget").fill("3200");
  await form.getByLabel("Job notes").fill("Pressure-treated unless the customer picks composite");
  await form.getByRole("button", { name: "Add checklist" }).click();
  const saved = page.getByRole("form", { name: `Deck ${stamp}` });
  await expect(saved).toBeVisible();
  await expect(saved.getByLabel("Materials budget")).toHaveValue("3200.00");

  await page.goto("/jobs/new");
  await page.getByLabel("Start from a template").selectOption(`Deck ${stamp}`);
  await expect(page.getByText("Adds 3 checklist items.")).toBeVisible();
  await expect(page.getByLabel("Job name")).toHaveValue(`Deck build ${stamp}`);
  await expect(page.getByLabel("Materials budget ($)")).toHaveValue("3200.00");
  await page.getByLabel("Customer", { exact: true }).fill(`Deck customer ${stamp}`);
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { name: `Deck build ${stamp}` })).toBeVisible();
  await page.getByRole("navigation", { name: "Job sections" }).getByRole("link", { name: /^Checklist/ }).click();
  await expect(page.getByText("0 of 3 done")).toBeVisible();
  await expect(page.getByLabel("Railings", { exact: true })).toBeVisible();
});
