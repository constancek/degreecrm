import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("job card menu and list labels; an invoice from the payment schedule; the customer says they'll pay another way; drip on a new estimate", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const name = `Harper ${stamp}`;
  const title = `Deck ${stamp}`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");
  const d = page.getByRole("dialog");

  // How to pay (Settings -> Invoices), shown to the customer.
  await page.goto("/settings?section=invoices");
  await page.getByText(/: invoices and proposals$/).click();
  const pay = page.locator("form", { has: page.getByLabel("Days until due") });
  await pay.getByLabel("How to pay, printed on every invoice").fill("Checks to Bulldog Remodel Group");
  await pay.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  const label = `Dusty ${stamp}`;
  await page.goto("/settings?section=labels");
  const labels = page.getByRole("region", { name: /^Bulldog.* job labels$/ });
  await labels.getByRole("button", { name: "+ New label" }).click();
  await d.getByLabel("Name").fill(label);
  await d.getByRole("button", { name: "Save" }).click();
  await expect(labels.getByText(label, { exact: true })).toBeVisible();

  // An approved proposal with one extra payment in its schedule.
  await page.goto("/quotes?new=1");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(name);
  await d.getByLabel("Project name").fill(title);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await d.getByLabel("Name").fill("Deck");
  await d.getByLabel("Price ($)").fill("10000");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Deck/ })).toBeVisible();
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await d.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by Harper/ })).toBeVisible();

  // The card menu: note, reassign, labels, send the work order.
  await page.goto("/jobs/board");
  const card = page.getByRole("article", { name: title });
  const actions = card.getByRole("button", { name: `Actions for ${title}` });
  await actions.click();
  if (shots) await page.screenshot({ path: `${shots}/small-card-menu.png` });
  await page.getByRole("menuitem", { name: "Add note" }).click();
  await d.getByLabel("Note (office only)").fill("Gate code is at the office");
  await d.getByRole("button", { name: "Add note" }).click();
  await expect(d).toBeHidden();
  await actions.click();
  await page.getByRole("menuitem", { name: "Reassign" }).click();
  await d.getByLabel("Project manager").selectOption({ index: 1 });
  await d.getByRole("button", { name: "Save" }).click();
  await expect(card.getByText(/^Project manager: /)).toBeVisible();
  await actions.click();
  await page.getByRole("menuitem", { name: "Text work order" }).click();
  await expect(d.getByLabel("Message")).not.toHaveValue("");
  await expect(d.getByRole("note", { name: "Before you send" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/small-send-work-order.png` });
  await d.getByRole("button", { name: "Cancel" }).click();

  // The Jobs List: a label straight from the row.
  await page.goto(`/jobs?q=${stamp}`);
  const row = page.getByRole("row", { name: title });
  await row.getByRole("button", { name: `Labels on ${title}` }).click();
  await d.getByRole("button", { name: `Add label ${label}` }).click();
  await expect(d.getByRole("button", { name: `Remove label ${label}` })).toBeVisible();
  await d.getByRole("button", { name: "Done" }).click();
  await expect(row).toContainText(label);
  if (shots) await page.screenshot({ path: `${shots}/small-list-label.png` });

  // A new invoice: add a scheduled payment.
  await row.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const jobUrl = page.url();
  await page.goto(`${jobUrl}?tab=notes`);
  await expect(page.getByText("Gate code is at the office")).toBeVisible();
  await page.goto(jobUrl);
  await page.getByRole("button", { name: "New invoice" }).click();
  const schedule = page.getByRole("region", { name: "Payment schedule" });
  await expect(schedule.getByRole("listitem").filter({ hasText: "Deposit" })).toContainText(/On BRG-INV-\d+/);
  await schedule.getByRole("button", { name: "Add Remaining balance" }).click();
  await expect(page.getByTestId("invoice-total")).toHaveText("$5,000.00");
  await expect(schedule.getByText("On this invoice")).toBeVisible();
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/small-invoice-schedule.png` });
  await page.getByRole("button", { name: "Get a link to send" }).click();
  const link = (await page.getByText(/\/i\/[\w-]+$/).textContent())!;

  // The customer, on a phone, will pay by check.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await c.getByRole("button", { name: "Pay with Other" }).click();
  const other = c.getByRole("region", { name: "Paying another way" });
  await other.getByLabel("Note (optional)").fill("Check in the mail Friday");
  if (shots) await c.screenshot({ path: `${shots}/small-pay-another-way.png`, fullPage: true });
  await other.getByRole("button", { name: "I'll pay another way" }).click();
  await expect(c.getByRole("status").filter({ hasText: "pay another way" })).toBeVisible();
  await ctx.close();
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "Offline requested" })).toContainText("Check in the mail Friday");
  await page.goto("/invoices?show=offline");
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Offline requested");
  if (shots) await page.screenshot({ path: `${shots}/small-offline-list.png` });

  // A new On-Site Estimate can start without a drip.
  await page.goto("/appointments");
  await page.getByRole("button", { name: /^New Appointment/ }).click();
  await page.getByRole("menuitem", { name: "On-Site Estimate" }).click();
  await d.getByRole("radio", { name: "New contact" }).check();
  await d.getByLabel("First Name").fill(`Drew${stamp}`);
  await d.getByLabel("Start drip").selectOption("none");
  if (shots) await d.getByLabel("Start drip").scrollIntoViewIfNeeded().then(() => page.screenshot({ path: `${shots}/small-drip.png` }));
  await d.getByRole("button", { name: "Schedule", exact: true }).click();
  const save = d.getByRole("button", { name: "Save anyway" });
  await expect(page.getByRole("status").filter({ hasText: "On-Site Estimate scheduled" }).or(save)).toBeVisible();
  if (await save.isVisible()) await save.click();
  await expect(page.getByRole("status").filter({ hasText: "On-Site Estimate scheduled" })).toBeVisible();
});
