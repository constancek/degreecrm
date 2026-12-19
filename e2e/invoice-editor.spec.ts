import { expect, test } from "@playwright/test";
import { login, ORIGIN, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("invoice editor: product lines, tax rate, details, late fee and discount after a payment", async ({ page, browser }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();

  // A product to add from.
  await page.goto("/quotes/products");
  await page.getByRole("button", { name: "+ Add product / service" }).click();
  await page.getByLabel("Name").fill(`Vanity ${stamp}`);
  await page.getByLabel("Price ($)").fill("450");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`Vanity ${stamp}`)).toBeVisible();

  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(`Editor job ${stamp}`);
  await page.getByLabel("Contract price ($)").fill("10000");
  await page.getByRole("button", { name: "Create job" }).click();
  await page.getByRole("button", { name: "New invoice" }).click();
  await expect(page.getByRole("heading", { name: /^BRG-INV-\d+$/ })).toBeVisible();

  await page.getByLabel("Add from products").selectOption({ label: `Vanity ${stamp} ($450.00)` });
  await expect(page.getByLabel("Description").first()).toHaveValue(`Vanity ${stamp}`);
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByLabel("Description").last().fill("Labor");
  await page.getByLabel("Price").last().fill("550");
  await page.getByLabel("Tax rate (%)").fill("7.8");
  // Labor isn't taxed: 7.8% of $450 = $35.10.
  await page.getByRole("checkbox", { name: "Taxable" }).last().uncheck();
  await expect(page.getByTestId("invoice-tax")).toHaveText("$35.10");
  await expect(page.getByTestId("invoice-total")).toHaveText("$1,035.10");
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/invoice-editor-tax.png`, fullPage: true });

  // Number, salesperson, address.
  const details = page.getByRole("region", { name: "Invoice details" });
  await details.getByRole("button", { name: "Edit" }).click();
  const dd = page.getByRole("dialog", { name: "Invoice details" });
  await dd.getByLabel("Invoice number").fill(`BRG-INV-T${stamp}`);
  await dd.getByLabel("Salesperson").selectOption({ index: 1 });
  await dd.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: `BRG-INV-T${stamp}` })).toBeVisible();
  await expect(details.getByText("Nobody")).toHaveCount(0);

  await page.getByRole("button", { name: "Get a link to send" }).click();
  const link = (await page.getByText(/\/i\/[\w-]+$/).textContent())!;
  const form = page.getByRole("form", { name: "Record a payment" });
  await form.getByLabel("Amount ($)").fill("35.10");
  await form.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("$1,000.00 owed")).toBeVisible();

  // DripJobs "More Actions": late fee and discount, allowed after a payment.
  await page.getByRole("button", { name: "Apply late fee" }).click();
  let dialog = page.getByRole("dialog", { name: "Apply late fee" });
  await dialog.getByLabel("Late fee ($)").fill("50");
  await dialog.getByLabel("Note").fill("Paid after the due date");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("$1,050.00 owed")).toBeVisible();
  await page.getByRole("button", { name: "Apply discount" }).click();
  dialog = page.getByRole("dialog", { name: "Apply discount" });
  await expect(dialog.getByRole("heading", { name: "Remaining balance: $1,050.00" })).toBeVisible();
  await dialog.getByRole("button", { name: "10%" }).click();
  await expect(dialog.getByLabel("Amount ($)")).toHaveValue("105.00");
  if (shots) await page.screenshot({ path: `${shots}/invoice-discount-dialog.png` });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("$945.00 owed")).toBeVisible();
  const adj = page.getByRole("region", { name: "Late fees and discounts" });
  await expect(adj.getByText("Discount (10%)")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/invoice-adjustments.png`, fullPage: true });

  // The customer sees both.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await expect(c.getByText("Late fee", { exact: true })).toBeVisible();
  await expect(c.getByText("Tax (7.8%)", { exact: true })).toBeVisible();
  await expect(c.getByText("Discount (10%)")).toBeVisible();
  await expect(c.getByText("$945.00").first()).toBeVisible();
  if (shots) await c.screenshot({ path: `${shots}/invoice-customer-adjusted.png`, fullPage: true });
  await ctx.close();

  // Removing the discount puts it back on.
  page.once("dialog", (d) => d.accept());
  await adj.getByRole("button", { name: /^Remove Discount/ }).click();
  await expect(page.getByText("$1,050.00 owed")).toBeVisible();

  // Download PDF saves a file.
  const href = (await page.getByRole("link", { name: "Download PDF" }).getAttribute("href"))!;
  const pdf = await page.request.get(`${ORIGIN}${href}`);
  expect(pdf.headers()["content-disposition"]).toMatch(/^attachment;/);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});
