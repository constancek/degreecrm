import { expect, test } from "@playwright/test";
import { ORIGIN, login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("Bulldog proposal: build it, customer picks a package and an add-on, signs; the job is scheduled", async ({ page, browser }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // A product to pick from.
  await page.goto("/quotes/products");
  await page.getByRole("button", { name: "+ Add product / service" }).click();
  let d = page.getByRole("dialog");
  await d.getByLabel("Name").fill(`Tile shower ${stamp}`);
  await d.getByLabel("Price ($)").fill("6400");
  await d.getByLabel("Description (scope of work)").fill("Scope of Work:\n1. Demo old tub\n2. Tile walls to ceiling");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: new RegExp(`^Tile shower ${stamp}`) })).toBeVisible();

  // New proposal for a new customer, from the Documents menu.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Proposals" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposals/ })).toBeVisible();
  await page.getByRole("button", { name: "+ New Proposal" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Casey ${stamp}`);
  await d.getByLabel("Street").fill("12 Sample Way");
  await d.getByLabel("City").fill("Mason");
  await d.getByLabel("Project name").fill(`Hall bath ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();

  // Two packages; the product goes in Silver, a typed price for Gold; an optional add-on; 6.75% tax.
  for (const [name, price] of [["Silver", ""], ["Gold", "9000"]]) {
    await page.getByRole("button", { name: "Add Package" }).click();
    await d.getByLabel("Package name").fill(name!);
    await d.getByLabel("Package price ($)").fill(price!);
    await d.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("article", { name: `Package ${name}` })).toBeVisible();
  }
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await d.getByLabel("Product or service").selectOption({ label: `Tile shower ${stamp} ($6,400.00)` });
  await expect(d.getByLabel("Name")).toHaveValue(`Tile shower ${stamp}`);
  await d.getByLabel("Package").selectOption({ label: "Silver" });
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: new RegExp(`^Tile shower ${stamp}`) })).toBeVisible();
  await page.getByRole("button", { name: "Add Optional" }).click();
  await d.getByLabel("Name").fill("Heated floor");
  await d.getByLabel("Price ($)").fill("1200");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Optional", { exact: true })).toBeVisible();
  await page.getByLabel("Tax rate (%)").fill("6.75");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await expect(page.getByTestId("builder-total")).toHaveText("$6,832.00");
  await page.getByRole("link", { name: "Custom sections" }).click();
  await page.getByRole("button", { name: "Add custom section" }).click();
  await d.getByLabel("Section title").fill("Warranty");
  await d.getByLabel("Section content").fill("Lifetime workmanship warranty.");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("article", { name: "Warranty" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/quote-builder.png`, fullPage: true });

  // Customer view (preview) and sending: opens the link, sends nothing.
  await page.getByRole("link", { name: "Customer view" }).click();
  await expect(page.getByText(/Customer view of BRG-P-/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await page.getByRole("link", { name: "Back to the builder" }).click();
  await page.getByRole("button", { name: "Send: open link and copy it" }).click();
  const link = (await page.getByText(/\/q\/[\w-]+$/).textContent())!.replace(/^Link( copied)?: /, "");
  await expect(page.getByText("Pending").first()).toBeVisible();
  expect((await page.request.get(link.replace("go.localhost", "localhost"), { maxRedirects: 0 })).status()).toBe(404);

  // The customer, on a phone: picks Gold, adds the heated floor, signs.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await expect(c.getByRole("heading", { level: 1, name: "Proposal" })).toBeVisible();
  await expect(c.getByText(`Hall bath ${stamp}`).first()).toBeVisible();
  await expect(c.getByTestId("quote-total")).toHaveText("$6,832.00");
  await c.getByRole("radio", { name: /Gold/ }).click();
  await c.getByLabel("Add Heated floor").check();
  await expect(c.getByTestId("quote-total")).toHaveText("$10,888.50");
  await expect(c.getByRole("region", { name: "Warranty" })).toContainText("Lifetime workmanship");
  expect(await c.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (shots) await c.screenshot({ path: `${shots}/quote-customer.png`, fullPage: true });
  await c.getByRole("button", { name: "Approve" }).last().click();
  const a = c.getByRole("dialog", { name: "Approve proposal" });
  await expect(a).toContainText("Gold package, with 1 add-on");
  await a.getByRole("button", { name: "Type", exact: true }).click();
  await a.getByLabel(/I accept this proposal/).check();
  await a.getByLabel(/I agree to sign electronically/).check();
  await a.getByRole("button", { name: /^Approve(, sign and pay deposit| and sign)$/ }).click();
  await expect(c.getByText(/Approved and signed by Casey/)).toBeVisible();
  await expect(c.getByRole("dialog")).toBeHidden();
  const pdf = await page.request.get(`${ORIGIN}${new URL(link).pathname}/pdf`, { headers: { host: "go.localhost:3100" } });
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await ctx.close();

  // Back in the office: approved, the job is Scheduled at the approved price, a draft deposit invoice waits.
  await page.reload();
  await expect(page.getByText(/Approved by Casey .* for \$10,888\.50 with an electronic signature/)).toBeVisible();
  await page.getByRole("link", { name: /^Job BRG-\d+$/ }).click();
  await expect(page.locator("h1 + span").first()).toHaveText("Scheduled");
  await expect(page.getByRole("listitem").filter({ hasText: /BRG-INV-/ })).toContainText(/Draft.*\$5,444\.25/);
  await page.getByRole("navigation", { name: "Job sections" }).getByRole("link", { name: /^Proposals \(1\)/ }).click();
  await expect(page.getByRole("region", { name: "Proposals" })).toContainText("$10,888.50");
});
