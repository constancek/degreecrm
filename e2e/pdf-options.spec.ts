import { writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("PDF options: color, other open invoices on the invoice PDF, and what the work order shows", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");
  const d = page.getByRole("dialog");

  await page.goto("/settings?section=pdf");
  await page.getByLabel("Main color").selectOption({ label: "Blue" });
  await page.getByLabel("List the customer's other open invoices").check();
  await page.getByLabel("Customer address").uncheck();
  await page.getByRole("button", { name: "Save PDF options" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Main color")).toHaveValue("blue");
  await expect(page.getByLabel("Customer address")).not.toBeChecked();
  if (shots) await page.screenshot({ path: `${shots}/pdf-options.png`, fullPage: true });

  // An approved proposal: its deposit invoice is a draft on the job; send it and print it.
  await page.goto("/quotes?new=1");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Lane ${stamp}`);
  await d.getByLabel("Project name").fill(`Patio ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await d.getByLabel("Name").fill("Patio pavers");
  await d.getByLabel("Price ($)").fill("6000");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Patio pavers/ })).toBeVisible();
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await d.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by/ })).toBeVisible();
  await page.getByRole("link", { name: /^Job BRG-/ }).click();
  await page.waitForURL(/\/jobs\//);
  const jobUrl = page.url().split("?")[0]!;
  await page.goto(`${jobUrl}?tab=invoices`);
  await page.getByRole("link", { name: /^BRG-INV-/ }).first().click();
  await page.waitForURL(/\/invoices\//);
  await page.getByRole("button", { name: "Get a link to send" }).click();
  const link = page.getByText(/\/i\/[\w-]+/).first();
  await expect(link.or(page.locator('input[value*="/i/"]')).first()).toBeVisible();
  const res = await page.request.get(`${page.url().split("?")[0]}/pdf`);
  const body = await res.body();
  expect(body.subarray(0, 5).toString()).toBe("%PDF-");
  if (shots) await writeFile(`${shots}/pdf-invoice.pdf`, body);

  // The work order has no address now.
  await page.goto(`${jobUrl}/work-order`);
  await expect(page.getByRole("heading", { level: 1, name: /^Work order/ })).toBeVisible();
  await expect(page.getByText("Patio pavers")).toBeVisible();
  await expect(page.getByText("Address:")).toHaveCount(0);

  // Back to the usual, so other tests see the normal documents.
  await page.goto("/settings?section=pdf");
  await page.getByLabel("Main color").selectOption({ label: "Company color" });
  await page.getByLabel("List the customer's other open invoices").uncheck();
  await page.getByLabel("Customer address").check();
  await page.getByRole("button", { name: "Save PDF options" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
});
