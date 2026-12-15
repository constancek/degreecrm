import { expect, test } from "@playwright/test";
import { login, ORIGIN, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("customer statement: make it, open the customer's link, download the PDF", async ({ page, browser }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();
  const name = `Stmt ${stamp}`;

  // A customer with one sent invoice.
  await page.goto("/invoices");
  await page.getByRole("button", { name: "+ New invoice" }).click();
  const create = page.getByRole("dialog", { name: "Create new invoice" });
  await create.getByLabel("Job name").fill(`Statement job ${stamp}`);
  await create.getByLabel("Customer name").fill(name);
  await create.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByRole("heading", { name: /^BRG-INV-\d+$/ })).toBeVisible();
  const number = (await page.getByRole("heading", { name: /^BRG-INV-/ }).textContent())!;
  await page.getByLabel("Description").first().fill("Framing");
  await page.getByLabel("Price").first().fill("2400");
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole("button", { name: "Get a link to send" }).click();
  await expect(page.getByText(/\/i\/[\w-]+$/)).toBeVisible();

  await page.goto(`/invoices?show=all&q=${encodeURIComponent(name)}`);
  await page.getByRole("link", { name, exact: true }).click();
  const card = page.getByRole("region", { name: "Statements" });
  await card.getByRole("button", { name: "Make statement" }).click();
  const dialog = page.getByRole("dialog", { name: "Make a statement" });
  await expect(dialog.getByLabel("Statement")).toHaveValue("current");
  await dialog.getByRole("button", { name: "Make statement" }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByText("Current (open invoices)")).toBeVisible();
  await expect(card.getByRole("button", { name: "Email statement" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Text statement" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/statement-customer-card.png`, fullPage: true });

  // The customer's link: the invoice and what's owed.
  const link = (await card.getByRole("link", { name: "Customer view" }).getAttribute("href"))!;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await expect(c.getByRole("link", { name: number })).toBeVisible();
  await expect(c.getByTestId("statement-balance")).toHaveText("$2,400.00");
  expect(await c.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (shots) await c.screenshot({ path: `${shots}/statement-customer-link.png`, fullPage: true });
  await ctx.close();
  const customerPdf = await page.request.get(`${ORIGIN}${new URL(link).pathname}/pdf`, { headers: { host: "go.localhost:3100" } });
  expect((await customerPdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // Download Statement PDF (office).
  const href = (await card.getByRole("link", { name: "Download PDF" }).getAttribute("href"))!;
  const pdf = await page.request.get(`${ORIGIN}${href}`);
  expect(pdf.headers()["content-disposition"]).toMatch(/^attachment;/);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});
