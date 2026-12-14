import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("custom fields: the owner adds one in Settings, the office fills it in on a customer", async ({ page }) => {
  await login(page);
  const stamp = Date.now();
  const label = `Gate code ${stamp}`;
  const d = page.getByRole("dialog");

  await page.goto("/settings?section=fields");
  const degree = page.getByRole("region", { name: "Degree of Comfort custom fields" });
  await degree.getByRole("button", { name: "+ New field" }).click();
  await d.getByLabel("Goes on").selectOption("customer");
  await d.getByLabel("Name").fill(label);
  await d.getByRole("button", { name: "Save" }).click();
  await expect(degree.getByText(label, { exact: true })).toBeVisible();

  await page.goto("/customers");
  await page.getByRole("button", { name: "Add customer" }).click();
  await d.getByLabel("Name").fill(`Field Person ${stamp}`);
  await d.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("heading", { name: `Field Person ${stamp}` })).toBeVisible();

  const more = page.getByRole("region", { name: "More details" });
  await expect(more).toContainText("Not set");
  await more.getByRole("button", { name: "Edit" }).click();
  await d.getByLabel(new RegExp(label)).fill("#4321");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(more).toContainText("#4321");
  await page.reload();
  await expect(page.getByRole("region", { name: "More details" })).toContainText("#4321");
});
