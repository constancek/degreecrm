import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

test("proposal terms: one proposal gets its own terms, then goes back to the Settings terms", async ({ page }) => {
  const stamp = Date.now();
  const d = page.getByRole("dialog");
  await login(page);
  await switchCompany(page, "Bulldog", "/quotes?new=1");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Terms ${stamp}`);
  await d.getByLabel("Project name").fill(`Patio ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();

  await page.getByRole("link", { name: "Custom sections" }).click();
  const terms = page.getByRole("article", { name: "Terms and conditions" });
  await expect(terms).toContainText("used on every proposal");
  await terms.getByRole("button", { name: "Edit terms for this proposal" }).click();
  await d.getByLabel("Terms (only this proposal changes)").fill(`Patio terms ${stamp}`);
  await d.getByRole("button", { name: "Save" }).click();
  await expect(terms).toContainText(`Patio terms ${stamp}`);
  await expect(terms).toContainText("Written for this proposal only.");

  page.once("dialog", (x) => x.accept());
  await terms.getByRole("button", { name: "Use terms from Settings" }).click();
  await expect(terms).toContainText("used on every proposal");
  await expect(terms).not.toContainText(`Patio terms ${stamp}`);
});

test("job costing: the owner chooses whether a company's job price counts sales tax", async ({ page }) => {
  const d = page.getByRole("dialog");
  await login(page);
  await page.goto("/settings?section=costing");
  const box = page.getByRole("region", { name: "Job costing" });
  const row = box.getByRole("listitem").filter({ hasText: "Bulldog Remodel Group" });
  await expect(row).toContainText("Price includes sales tax");
  await row.getByRole("button", { name: "Change" }).click();
  await d.getByLabel("The price before sales tax").check();
  await d.getByRole("button", { name: "Save" }).click();
  await expect(row).toContainText("Price before sales tax");
  await row.getByRole("button", { name: "Change" }).click();
  await d.getByLabel("The price including sales tax").check();
  await d.getByRole("button", { name: "Save" }).click();
  await expect(row).toContainText("Price includes sales tax");
});
