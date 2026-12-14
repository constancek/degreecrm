import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("discounts: the owner saves one in Settings and it's picked on a Bulldog proposal as a percent", async ({ page }) => {
  const stamp = Date.now();
  const d = page.getByRole("dialog");
  await login(page);

  await page.goto("/settings?section=discounts");
  const box = page.getByRole("region", { name: "Bulldog Remodel Group discounts" });
  await box.getByRole("button", { name: "+ New discount" }).click();
  await d.getByLabel("Name (shown to the customer)").fill(`Veteran ${stamp}`);
  await d.getByRole("combobox", { name: "Off in" }).selectOption("percent");
  await d.getByLabel("How much").fill("10");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(box.getByText(`Veteran ${stamp}`, { exact: true })).toBeVisible();
  await expect(box).toContainText("10% off");

  await switchCompany(page, "Bulldog", "/quotes?new=1");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Dana ${stamp}`);
  await d.getByLabel("Project name").fill(`Deck ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await d.getByLabel("Name").fill("Deck boards");
  await d.getByLabel("Price ($)").fill("4000");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("builder-total")).toContainText("4,000");

  await page.getByRole("button", { name: "Apply discount" }).click();
  await d.getByRole("combobox", { name: "Saved discount" }).selectOption({ label: `Veteran ${stamp}, 10% off` });
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`Veteran ${stamp} (10%)`)).toBeVisible();
  await expect(page.getByTestId("builder-total")).toContainText("3,600");
});
