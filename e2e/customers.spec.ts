import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("a customer's record, equipment, a service plan and a Bulldog job", async ({ page }) => {
  const stamp = Date.now();
  const name = `Pat ${stamp}`;
  await login(page);
  const d = page.getByRole("dialog");

  await page.goto("/plans");
  await page.getByRole("button", { name: "New plan type" }).click();
  await d.getByLabel("Plan name").fill(`Club ${stamp}`);
  await d.getByLabel("Price ($)").fill("199");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`Club ${stamp}`)).toBeVisible();

  await page.getByRole("link", { name: "Customers", exact: true }).click();
  await page.getByRole("button", { name: "Add customer" }).click();
  await d.getByLabel("Name").fill(name);
  await d.getByLabel("Mobile phone").fill(`937${String(stamp).slice(-7)}`.replace(/^937[01]/, "9375"));
  await d.getByLabel("Tags, separated by commas").fill("Landlord");
  await d.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.getByRole("button", { name: "Add an address" }).click();
  await d.getByLabel("Street").fill("12 Oak St");
  await d.getByRole("button", { name: "Add address" }).click();
  await expect(page.getByRole("heading", { name: "12 Oak St, Cincinnati" })).toBeVisible();
  await page.getByRole("button", { name: "Add equipment" }).click();
  await d.getByLabel("What it is").fill("Furnace");
  await d.getByLabel("Make").fill("Acme");
  await d.getByLabel("Installed").fill("2019-05-01");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("installed May 1, 2019")).toBeVisible();

  await page.getByRole("navigation", { name: "Customer sections" }).getByRole("link", { name: "Service plans" }).click();
  await page.getByRole("button", { name: "Start a plan" }).click();
  await d.getByRole("combobox", { name: "Plan" }).selectOption({ label: `Club ${stamp}, $199 a year` });
  await d.getByRole("button", { name: "Start plan" }).click();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Record payment" }).click();
  await d.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/\$199 paid .*\(Check\)/)).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/customer.png`, fullPage: true });
  await page.goto("/plans");
  await expect(page.getByRole("listitem").filter({ hasText: name })).toHaveCount(1);
  if (shots) await page.screenshot({ path: `${shots}/plans.png`, fullPage: true });
  page.on("dialog", (x) => x.accept());
  await page.getByRole("listitem").filter({ hasText: name }).getByRole("button", { name: "Book it" }).click();
  await expect(page.getByRole("heading", { name: `Club ${stamp} visit` })).toBeVisible();

  await page.getByRole("link", { name, exact: true }).click();
  await page.getByRole("navigation", { name: "Customer sections" }).getByRole("link", { name: "Jobs and leads" }).click();
  await page.getByRole("link", { name: "New Bulldog job" }).click();
  await page.getByLabel("Job name").fill(`Bath ${stamp}`);
  await expect(page.getByLabel("Job address")).toHaveValue("12 Oak St");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { name: `Bath ${stamp}` })).toBeVisible();
  await page.getByRole("link", { name, exact: true }).click();
  await page.getByRole("navigation", { name: "Customer sections" }).getByRole("link", { name: "Jobs and leads" }).click();
  await expect(page.getByRole("link", { name: `Bath ${stamp}` })).toBeVisible();

  // Bulldog's look of the same page: money cards on top and pill tabs; Degree keeps its Summary card.
  const customerUrl = page.url().replace(/\?.*$/, "");
  await expect(page.getByRole("region", { name: "Money" })).toHaveCount(0);
  await switchCompany(page, "Bulldog", customerUrl);
  const money = page.getByRole("region", { name: "Money" });
  await expect(money).toContainText("Open balance");
  await expect(money).toContainText("Lifetime revenue");
  await expect(money).toContainText("0 open");
  await expect(page.getByText(/^Customer since /)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Personal Information" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Addresses" })).toBeVisible();
  await expect(page.getByText("12 Oak St, Cincinnati")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Customer sections" }).getByRole("link", { name: "Jobs (1)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add equipment" })).toHaveCount(0);

  // Bulldog's contact list: a table with a source filter, and a CSV export for the owner.
  await page.goto("/customers?q=" + stamp);
  await expect(page.getByRole("heading", { name: /^Contact List/ })).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText("Homeowner");
  const csv = await (await page.request.get(`/customers/export?q=${stamp}`)).text();
  expect(csv.replace(/^\uFEFF/, "").split("\r\n")[0]).toBe("Name,Email,Phone,Type,Source,Street,Unit,City,State,Zip,Business,Salesperson,Website,Tags,Balance,Customer since,Archived");
  expect(csv).toContain(`${name},,`);
  expect(csv).toContain("12 Oak St");
  if (shots) await page.screenshot({ path: `${shots}/customer-bulldog.png`, fullPage: true });
  await switchCompany(page, "Degree", customerUrl);

  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [page.url(), "/customers", "/plans"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test("import customers from a CSV file", async ({ page }) => {
  const stamp = Date.now();
  await login(page);
  await page.goto("/customers");
  await page.getByRole("link", { name: "Import" }).click();
  const csv = `Name,Phone,Email,Street\nImported ${stamp},,i${stamp}@x.test,9 Elm St\n,,,\nNo Phone ${stamp},12,,`;
  await page.getByLabel("CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByText("2 customers to add, with 1 address.")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/import.png`, fullPage: true });
  await page.getByRole("button", { name: "Add 2 customers" }).click();
  await expect(page.getByText("2 customers added.")).toBeVisible();
  await page.getByRole("link", { name: "See customers" }).click();
  await expect(page.getByRole("link", { name: `Imported ${stamp}` })).toBeVisible();
});
