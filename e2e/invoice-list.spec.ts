import { expect, test } from "@playwright/test";
import { login, ORIGIN, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("invoice list: new job + invoice in one step, amount filter, receive payment, export", async ({ page }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();

  await page.goto("/invoices");
  await page.getByRole("button", { name: "+ New invoice" }).click();
  const create = page.getByRole("dialog", { name: "Create new invoice" });
  await create.getByLabel("Job name").fill(`List job ${stamp}`);
  await create.getByLabel("Customer name").fill(`Lee ${stamp}`);
  await create.getByLabel("Phone").fill("5135550193");
  await create.getByLabel("Job address").fill("12 Oak St");
  await create.getByLabel("City").fill("Mason");
  if (shots) await page.screenshot({ path: `${shots}/invoice-new-dialog.png` });
  await create.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByRole("heading", { name: /^BRG-INV-\d+$/ })).toBeVisible();
  const number = (await page.getByRole("heading", { name: /^BRG-INV-/ }).textContent())!;
  await expect(page.getByRole("region", { name: "Invoice details" }).getByText("12 Oak St", { exact: false })).toBeVisible();

  await page.getByLabel("Description").first().fill("Deck boards");
  await page.getByLabel("Price").first().fill(`${(stamp % 900) + 1234}.56`);
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole("button", { name: "Get a link to send" }).click();
  await expect(page.getByText(/\/i\/[\w-]+$/)).toBeVisible();
  const amount = `${(stamp % 900) + 1234}.56`;

  // Amount filter finds exactly this one.
  await page.goto("/invoices?show=all");
  await page.getByLabel("Type").selectOption("amount");
  await page.getByLabel("Is").selectOption("eq");
  await page.getByLabel("Dollars").fill(amount);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("link", { name: number, exact: true })).toBeVisible();
  await expect(page.getByRole("row", { name: "Totals" })).toContainText("1 invoice");
  if (shots) await page.screenshot({ path: `${shots}/invoice-list-filtered.png`, fullPage: true });

  // Export what's shown.
  const href = (await page.getByRole("link", { name: "Export invoices" }).getAttribute("href"))!;
  expect(href).toContain("by=amount");
  const file = await page.request.get(`${ORIGIN}${href}`);
  expect(file.headers()["content-disposition"]).toMatch(/^attachment; filename="invoices-/);
  const text = await file.text();
  expect(text).toContain(number);
  expect(text.trim().split("\r\n")).toHaveLength(2);

  // Receive payment from the list: pick the invoice, mark it a deposit, add a note.
  await page.getByRole("button", { name: "Receive payment" }).click();
  const dialog = page.getByRole("dialog", { name: "Receive payment" });
  const value = (await dialog.locator("option", { hasText: `${number},` }).getAttribute("value"))!;
  await dialog.getByLabel("Invoice").selectOption(value);
  await expect(dialog.getByLabel("Amount ($)")).toHaveValue(amount);
  await dialog.getByLabel("Amount ($)").fill("500");
  await dialog.getByLabel("Note (office only)").fill("Paid at the walk-through");
  await dialog.getByLabel("Deposit payment").check();
  await expect(dialog.getByLabel(/^Text a receipt to/)).toBeEnabled();
  if (shots) await page.screenshot({ path: `${shots}/invoice-receive-dialog.png` });
  await dialog.getByRole("button", { name: "Record payment" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("link", { name: number, exact: true }).click();
  const row = page.getByLabel("Payment of $500.00");
  await expect(row).toContainText("(deposit)");
  await expect(row).toContainText("Paid at the walk-through");
});
