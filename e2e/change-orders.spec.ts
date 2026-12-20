import { expect, test } from "@playwright/test";
import { ORIGIN, login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("Bulldog change order: from an approved proposal, add a declined option and a credit, customer signs; the job total goes up", async ({ page, browser }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // An approved proposal: one line, one add-on the customer passes on.
  await page.goto("/quotes?new=1");
  let d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Jordan ${stamp}`);
  await d.getByLabel("Project name").fill(`Kitchen ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Name").fill("Cabinets");
  await d.getByLabel("Price ($)").fill("10000");
  await d.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Add Optional" }).click();
  await d.getByLabel("Name").fill("Spice rack");
  await d.getByLabel("Price ($)").fill("300");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Optional", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by Jordan/ })).toBeVisible();

  // The proposal is locked; change it through a change order. The passed-on add-on starts one.
  const cos = page.getByRole("region", { name: "Change Orders" });
  await expect(cos.getByText("Declined options")).toBeVisible();
  await cos.getByRole("button", { name: "Add Spice rack to a change order" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Change Order BRG-CO-\d+$/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: /^Spice rack/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item" }).click();
  d = page.getByRole("dialog");
  await expect(d.getByText("Optional (the customer can add it)")).toBeHidden();
  await d.getByLabel("Name").fill("Old sink credit");
  await d.getByLabel("Price ($)").fill("-50");
  await d.getByLabel("Taxable").uncheck();
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("co-builder-total")).toHaveText("$250.00");
  await page.getByRole("button", { name: "Edit details" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Title (shown to the customer)").fill("Pantry upgrade");
  await d.getByLabel("Why the change (shown to the customer)").fill("You asked for the spice rack after all.");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Pantry upgrade").first()).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/change-order-builder.png`, fullPage: true });

  await page.getByRole("button", { name: "Send: copy the link" }).click();
  const link = (await page.getByText(/\/co\/[\w-]+$/).textContent())!.replace(/^Link( copied)?: /, "");
  await expect(page.getByText(/^Change order BRG-CO-\d+ sent for/)).toBeVisible();
  expect((await page.request.get(link.replace("go.localhost", "localhost"), { maxRedirects: 0 })).status()).toBe(404);

  // The customer, on a phone, signs.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await expect(c.getByRole("heading", { name: "Pantry upgrade" })).toBeVisible();
  await expect(c.getByTestId("co-total")).toContainText("$250.00");
  await expect(c.getByText("New project total if approved")).toBeVisible();
  await expect(c.getByText("$10,250.00")).toBeVisible();
  if (shots) await c.screenshot({ path: `${shots}/change-order-customer.png`, fullPage: true });
  await c.getByRole("button", { name: "Approve change order" }).click();
  const sign = c.getByRole("dialog");
  await sign.getByRole("button", { name: "Type", exact: true }).click();
  await sign.getByLabel(/I approve this change/).check();
  await sign.getByRole("button", { name: "Approve and sign" }).click();
  await expect(c.getByRole("status").filter({ hasText: /Approved and signed by Jordan/ })).toBeVisible();
  await expect(c.getByRole("dialog")).toBeHidden();
  await expect(c.getByRole("link", { name: "Download Change Order PDF" })).toBeVisible();
  const coPdf = await page.request.get(`${ORIGIN}${new URL(link).pathname}/pdf`, { headers: { host: "go.localhost:3100" } });
  expect((await coPdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  // From there, the approved proposal shows its change orders above it, each signed (DripJobs-style cards).
  await c.getByRole("link", { name: "See your approved proposal and all its change orders" }).click();
  const coList = c.getByRole("region", { name: "Change orders" });
  const card = coList.getByRole("article", { name: /^Change order BRG-CO-\d+$/ });
  await expect(card).toContainText("Accepted");
  await expect(card.getByTestId("co-total")).toContainText("$250.00");
  await expect(card.getByRole("link", { name: "Download Signed Change Order PDF" })).toBeVisible();
  await ctx.close();

  // The office sees it accepted, the job total up, and its invoice already drafted.
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: /^Accepted by Jordan .* for \$250\.00 with an electronic signature/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Draft an invoice for it" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "See its invoice" })).toBeVisible();
  await page.getByRole("link", { name: /^Job BRG-/ }).click();
  await expect(page.getByText("$10,250.00").first()).toBeVisible();
  await page.goto("/change-orders?show=accepted");
  await expect(page.getByRole("link", { name: /^BRG-CO-\d+$/ }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: `Jordan ${stamp}` })).toBeVisible();
});
