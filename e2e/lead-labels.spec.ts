import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const shots = process.env.SHOTS;

test("Degree lead labels: the owner makes one in Settings, tags a lead, and it shows on the pipeline card", async ({ page }) => {
  const stamp = Date.now();
  const name = `Hot ${stamp}`.slice(0, 20);
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  await page.goto("/settings?section=labels");
  const degree = page.getByRole("region", { name: /^Degree.* job labels$/ });
  await degree.getByRole("button", { name: "+ New label" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Name").fill(name);
  await d.getByRole("button", { name: "Save" }).click();
  await expect(degree.getByText(name, { exact: true })).toBeVisible();
  await expect(degree.getByText("0 leads").first()).toBeVisible();

  await page.goto("/pipeline");
  const card = page.locator("[data-lead-id]").first();
  const leadId = await card.getAttribute("data-lead-id");
  await page.goto(`/leads/${leadId}`);
  const labels = page.getByRole("group", { name: "Labels" });
  await labels.getByText("+ Add label").click();
  await labels.getByRole("button", { name: `Add label ${name}` }).click();
  // Saved once the menu offers to remove it.
  await expect(labels.getByRole("button", { name: `Remove label ${name}` })).toBeAttached();

  await page.goto("/pipeline");
  await expect(page.locator(`[data-lead-id="${leadId}"]`).getByText(name, { exact: true })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/lead-labels.png` });
});
