import { expect, test } from "@playwright/test";
import { login, ORIGIN, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("bill part of a contract, the customer opens it, the office records the payment", async ({ page, browser }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  await expect(page.getByRole("heading", { name: "Jobs", exact: true })).toBeVisible();
  const stamp = Date.now();

  await page.goto("/settings?section=company");
  const info = page.getByRole("form", { name: /: company information$/ });
  await info.getByLabel("Company address, printed on invoices and proposals").fill("100 Test Street\nCincinnati, OH 45202");
  await info.getByRole("button", { name: "Save" }).click();
  await expect(info.getByRole("status")).toHaveText("Saved");
  await page.goto("/settings?section=invoices");
  await page.getByText(/: invoices and proposals$/).click();
  await page.getByLabel("How to pay, printed on every invoice").fill("Checks to Bulldog Remodel Group");
  await page.locator("form", { has: page.getByLabel("Days until due") }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(`Invoice job ${stamp}`);
  await page.getByLabel("Contract price ($)").fill("10000");
  await page.getByRole("button", { name: "Create job" }).click();
  await page.getByRole("button", { name: "New invoice" }).click();
  await expect(page.getByRole("heading", { name: /^BRG-INV-\d+$/ })).toBeVisible();
  const number = (await page.getByRole("heading", { name: /^BRG-INV-/ }).textContent())!;
  await expect(page.getByRole("button", { name: "Get a link to send" })).toBeDisabled();

  await page.getByLabel("Percent of contract").fill("30");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByLabel("Description").last().fill("Extra outlet");
  await page.getByLabel("Quantity").last().fill("2");
  await page.getByLabel("Price").last().fill("150.50");
  await expect(page.getByTestId("invoice-total")).toHaveText("$3,301.00");
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/invoice-edit.png`, fullPage: true });
  await page.getByLabel("Note on the invoice").fill("Thanks");
  await page.getByRole("button", { name: "Get a link to send" }).click();
  await expect(page.getByText("Save your changes first")).toBeVisible();
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole("button", { name: "Get a link to send" }).click();
  const link = (await page.getByText(/\/i\/[\w-]+$/).textContent())!;

  // Customer pages exist on the client host only.
  expect((await page.request.get(link.replace("go.localhost", "localhost"), { maxRedirects: 0 })).status()).toBe(404);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await expect(c.getByText("30% of the $10,000 contract")).toBeVisible();
  await expect(c.getByText("Checks to Bulldog Remodel Group")).toBeVisible();
  expect(await c.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (shots) await c.screenshot({ path: `${shots}/invoice-customer.png`, fullPage: true });
  const pdf = await page.request.get(`${ORIGIN}${new URL(link).pathname}/pdf`, { headers: { host: "go.localhost:3100" } });
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await page.reload();
  await expect(page.getByText(/Link first opened/)).toBeVisible();
  const form = page.getByRole("form", { name: "Record a payment" });
  await form.getByLabel("Amount ($)").fill("301");
  await form.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("$3,000.00 owed")).toBeVisible();
  await expect(form.getByLabel("Amount ($)")).toHaveValue("3000.00");
  if (shots) await page.screenshot({ path: `${shots}/invoice-paid.png`, fullPage: true });
  await form.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Paid in full")).toBeVisible();
  await c.reload();
  await expect(c.getByText("Paid in full. Thank you.")).toBeVisible();

  await page.getByRole("link", { name: `← Invoice job ${stamp}` }).click();
  await expect(page.getByText("Billed $3,301.00, received $3,301.00, owed $0.00.")).toBeVisible();
  await page.goto("/invoices?show=all");
  await expect(page.getByRole("row", { name: new RegExp(number) })).toContainText("Paid");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/invoices?show=all", "/jobs", "/sales/list"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});
