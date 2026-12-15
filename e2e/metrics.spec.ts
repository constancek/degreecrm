import { expect, test } from "@playwright/test";
import { login, ORIGIN, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("metrics: figures, table / chart, a row opens its report; reports filter, total and download; phone", async ({ page }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/sales/list");

  // A lead, and an invoice for work without a proposal.
  await page.getByRole("button", { name: "New Lead" }).click();
  const lead = page.getByRole("dialog", { name: "New lead" });
  await lead.getByLabel("Deal name").fill(`Metric deal ${stamp}`);
  await lead.getByLabel("Customer name").fill(`Mia ${stamp}`);
  await lead.getByLabel("Phone").fill("513-555-0195");
  await lead.getByLabel("Lead source").fill(`Src ${stamp}`);
  await lead.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Metric deal ${stamp}` })).toBeVisible();
  await page.goto("/invoices");
  await page.getByRole("button", { name: "+ New invoice" }).click();
  const create = page.getByRole("dialog", { name: "Create new invoice" });
  await create.getByLabel("Job name").fill(`Metric job ${stamp}`);
  await create.getByLabel("Customer name").fill(`Ned ${stamp}`);
  await create.getByLabel("Phone").fill("5135550196");
  await create.getByLabel("Job address").fill("14 Oak St");
  await create.getByLabel("City").fill("Mason");
  await create.getByRole("button", { name: "Next step" }).click();
  await page.getByLabel("Description").first().fill(`Tile ${stamp}`);
  await page.getByLabel("Price").first().fill("4321.50");
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole("button", { name: "Get a link to send" }).click();
  await expect(page.getByText(/\/i\/[\w-]+$/)).toBeVisible();

  await page.getByRole("link", { name: "Metrics", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Metrics" })).toBeVisible();
  await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Today", exact: true }).click();
  await expect(page).toHaveURL(/period=today/);
  const overview = page.getByRole("region", { name: "Overview" });
  for (const name of ["Sales", "Jobs won", "Average job size", "Closing ratio", "Set rate", "Appointments"]) await expect(overview.getByRole("link", { name: `${name}: see details` })).toBeVisible();
  await expect(page.getByRole("region", { name: "Key insights" }).getByRole("listitem").first()).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/metrics.png`, fullPage: true });

  // Chart view holds the same figures; the table's row opens the report for that source.
  const card = page.getByRole("region", { name: "Leads by source" });
  await card.getByRole("button", { name: "Chart" }).click();
  await expect(card.getByRole("list", { name: "Leads by source chart" }).getByRole("listitem").first()).toBeVisible();
  const products = page.getByRole("region", { name: "Sales by product" });
  await products.getByRole("button", { name: "Chart" }).click();
  if (shots) await page.screenshot({ path: `${shots}/metrics-chart.png`, fullPage: true });
  await card.getByRole("button", { name: "Table" }).click();
  const more = card.getByRole("button", { name: /^Show all/ });
  if (await more.isVisible()) await more.click();
  await card.getByRole("link", { name: `Src ${stamp}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sales reports" })).toBeVisible();
  await expect(page.getByTestId("report-total")).toHaveText("1 lead");
  await expect(page.getByRole("link", { name: `Mia ${stamp}` })).toBeVisible();

  // Sales report: a filter, the total and the file.
  await page.getByRole("navigation", { name: "Report" }).getByRole("link", { name: "Production" }).click();
  const filters = page.getByRole("form", { name: "Report filters" });
  await filters.getByLabel("Product or service").selectOption(`Tile ${stamp}`);
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByTestId("report-total")).toHaveText("1 item, $4,321.50");
  if (shots) await page.screenshot({ path: `${shots}/metrics-report.png`, fullPage: true });
  const href = (await page.getByRole("link", { name: "Download CSV" }).getAttribute("href"))!;
  const file = await page.request.get(`${ORIGIN}${href}`);
  expect(file.headers()["content-disposition"]).toMatch(/filename="Bulldog Production .*\.csv"/);
  const text = await file.text();
  expect(text).toContain("4321.50");
  expect(text.trim().split("\r\n")).toHaveLength(2);

  // Custom dates with nothing in them.
  await filters.getByLabel("Dates").selectOption("custom");
  await filters.getByLabel("From").fill("2020-01-01");
  await filters.getByLabel("To", { exact: true }).fill("2020-01-31");
  await filters.getByLabel("Product or service").selectOption("");
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByTestId("report-total")).toHaveText("0 items, $0.00");
  await expect(page.getByText("Nothing matches. Try other dates or fewer filters.")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/metrics", "/metrics/reports?report=sales"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  await page.goto("/metrics");
  if (shots) await page.screenshot({ path: `${shots}/metrics-phone.png`, fullPage: true });

  // Degree keeps its own reports.
  await page.setViewportSize({ width: 1440, height: 900 });
  await switchCompany(page, "Degree", "/metrics");
  await expect(page).toHaveURL(/\/reports$/);
});
