import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { login, ORIGIN, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("products: category and SKU, filters, bulk change, duplicate, export; company information shows on the invoice", async ({ page, browser }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/quotes/products");

  for (const [name, sku] of [[`Grout ${stamp}`, `G-${stamp}`], [`Sealer ${stamp}`, ""]]) {
    await page.getByRole("button", { name: "+ Add product / service" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Name").fill(name!);
    await d.getByLabel("Category").fill(`Bath ${stamp}`);
    await d.getByLabel("SKU / barcode").fill(sku!);
    await d.getByLabel("Price ($)").fill("25");
    await d.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("checkbox", { name: `Select ${name}`, exact: true })).toBeVisible();
  }
  const filters = page.getByRole("form", { name: "Filter products" });
  await filters.getByLabel("Category").selectOption(`Bath ${stamp}`);
  await filters.getByRole("button", { name: "Search" }).click();
  await expect(page.getByTestId("product-count")).toHaveText("2 items");

  // Both become inactive products.
  await page.getByRole("checkbox", { name: "Select all products" }).check();
  await page.getByText("Bulk actions").click();
  const bulk = page.getByRole("form", { name: "Bulk changes" });
  await bulk.getByLabel("Type").selectOption("product");
  await bulk.getByLabel("Status").selectOption("inactive");
  if (shots) await page.screenshot({ path: `${shots}/products.png`, fullPage: true });
  await bulk.getByRole("button", { name: "Change ticked" }).click();
  await expect(bulk.getByRole("status")).toHaveText("2 changed");
  await expect(page.getByRole("row", { name: new RegExp(`Grout ${stamp}`) })).toContainText("Inactive");

  await page.getByRole("button", { name: `Duplicate Grout ${stamp}` }).click();
  await expect(page.getByTestId("product-count")).toHaveText("3 items");
  const file = await page.request.get(`${ORIGIN}${await page.getByRole("link", { name: "Export CSV" }).getAttribute("href")}`);
  const text = await file.text();
  expect(text).toContain(`Grout ${stamp} (copy),Product,Bath ${stamp},,,25.00,ea,Yes,Inactive`);
  expect(text.trim().split("\r\n")).toHaveLength(4);
  const [ticked] = await Promise.all([
    page.waitForEvent("download"),
    (async () => {
      await page.getByRole("checkbox", { name: `Select Sealer ${stamp}`, exact: true }).check();
      await page.getByRole("checkbox", { name: `Select Grout ${stamp}`, exact: true }).uncheck();
      await bulk.getByRole("button", { name: "Export ticked" }).click();
    })(),
  ]);
  expect(ticked.suggestedFilename()).toMatch(/^products-.*\.csv$/);

  await page.getByText(/^Categories \(/).click();
  await page.getByRole("listitem", { name: `Bath ${stamp}` }).getByRole("button", { name: "Rename" }).click();
  await page.getByRole("dialog").getByLabel("Category name").fill(`Wet ${stamp}`);
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("listitem", { name: `Wet ${stamp}` })).toContainText("(3)");

  // Company information.
  await page.goto("/settings?section=company");
  const info = page.getByRole("form", { name: /: company information$/ });
  await info.getByLabel("License number, printed on PDFs").fill("LIC-42");
  await info.getByLabel("Show the tax registration number on invoices").check();
  await info.getByLabel("Tax registration number", { exact: true }).fill("");
  await info.getByRole("button", { name: "Save" }).click();
  await expect(info.getByRole("alert")).toContainText("Enter the tax registration number");
  await info.getByLabel("Tax registration number", { exact: true }).fill(`TR-${stamp}`);
  await info.getByLabel("Company address, printed on invoices and proposals").fill("100 Test Street\nCincinnati, OH 45202");
  await info.getByLabel("Payments go to the same address").uncheck();
  await info.getByLabel(/^Billing address/).fill("PO Box 9\nMason, OH 45040");
  await info.getByRole("button", { name: "Save" }).click();
  await expect(info.getByRole("status")).toHaveText("Saved");
  if (shots) await page.screenshot({ path: `${shots}/company-info.png`, fullPage: true });

  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(`Info job ${stamp}`);
  await page.getByLabel("Contract price ($)").fill("1000");
  await page.getByRole("button", { name: "Create job" }).click();
  await page.getByRole("button", { name: "New invoice" }).click();
  await page.getByLabel("Description").first().fill("Work");
  await page.getByLabel("Price").first().fill("1000");
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole("button", { name: "Get a link to send" }).click();
  const pdf = await page.request.get(`${new URL(page.url()).pathname}/pdf`);
  expect(pdf.headers()["content-type"]).toContain("pdf");
  if (shots) writeFileSync(`${shots}/company-invoice.pdf`, await pdf.body());
  const link = (await page.getByText(/\/i\/[\w-]+$/).textContent())!;
  const c = await (await browser.newContext()).newPage();
  await c.goto(link.trim());
  await expect(c.getByText(`TR-${stamp}`)).toBeVisible();

  // Phone width doesn't scroll sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/quotes/products", "/settings?section=company"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  // Leave the switch off for other tests.
  await info.getByLabel("Show the tax registration number on invoices").uncheck();
  await info.getByLabel("Payments go to the same address").check();
  await info.getByRole("button", { name: "Save" }).click();
  await expect(info.getByRole("status")).toHaveText("Saved");
});
