import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("Bulldog builder: Add Multiple, item type and measurements, fixed deposit, project address", async ({ page }) => {
  test.setTimeout(150_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // Two products in the list.
  for (const [name, price, unit, kind] of [
    [`Tile ${stamp}`, "12", "sqft", "Product"],
    [`Demo ${stamp}`, "800", "ea", "Service"],
  ] as const) {
    await page.goto("/quotes/products");
    await page.getByRole("button", { name: "+ Add product / service" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Name").fill(name);
    await d.getByLabel("Item type").selectOption({ label: kind });
    await d.getByLabel("Price ($)").fill(price);
    await d.getByLabel("Unit").fill(unit);
    await d.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(name).first()).toBeVisible();
  }

  // A proposal.
  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Casey ${stamp}`);
  await d.getByLabel("Street").fill("5 Sample Way");
  await d.getByLabel("City").fill("Mason");
  await d.getByLabel("Project name").fill(`Bath ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();

  // Add Multiple.
  await page.getByRole("button", { name: "Add Multiple" }).click();
  const m = page.getByRole("dialog");
  await m.getByLabel("Search products and services").fill(String(stamp));
  await m.getByLabel(`Add Tile ${stamp}`).check();
  await m.getByLabel(`Quantity of Tile ${stamp}`).fill("100");
  await m.getByLabel(`Add Demo ${stamp}`).check();
  await m.getByRole("button", { name: "Add selected" }).click();
  await expect(page.getByRole("cell", { name: new RegExp(`^Tile ${stamp}`) })).toBeVisible();
  await expect(page.getByRole("cell", { name: new RegExp(`^Demo ${stamp}`) })).toBeVisible();

  // A line with measurements.
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  const it = page.getByRole("dialog");
  await it.getByLabel("Name").fill("Stairs");
  await it.getByLabel("Item type").selectOption({ label: "Product" });
  await it.getByLabel("Price ($)").fill("1000");
  await it.getByText("Calculator", { exact: true }).click();
  await it.getByLabel("Length").fill("12");
  await it.getByLabel("Width").fill("7.5");
  await expect(it.getByLabel("Quantity", { exact: true })).toHaveValue("90");
  await it.getByLabel("Quantity", { exact: true }).fill("1");
  await it.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Length 12 · Width 7.5")).toBeVisible();

  // A $500 deposit instead of a percent. Total = 1,200 + 800 + 1,000 = $3,000.
  await page.getByLabel("Deposit", { exact: true }).fill("500");
  await page.getByLabel("Deposit in", { exact: true }).selectOption("usd");
  await page.getByLabel("Tax rate (%)").fill("0");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Deposit in", { exact: true })).toHaveValue("usd");
  await expect(page.getByLabel("Deposit", { exact: true })).toHaveValue("500.00");

  // Another project address for this proposal.
  await page.getByRole("button", { name: "Project address" }).click();
  const a = page.getByRole("dialog");
  await a.getByLabel("New street").fill("9 Lake Rd");
  await a.getByLabel("New city").fill("Loveland");
  await a.getByLabel("New state").fill("OH");
  await a.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  if (shots) await page.screenshot({ path: `${shots}/builder-gaps-builder.png`, fullPage: true });

  // The customer view shows the address and the fixed deposit.
  await page.getByRole("link", { name: "Customer view" }).click();
  await expect(page.getByText(/9 Lake Rd/).first()).toBeVisible();
  await expect(page.getByText("$500.00").first()).toBeVisible();
  await expect(page.getByText("$3,000.00").first()).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/builder-gaps-customer.png`, fullPage: true });
});
