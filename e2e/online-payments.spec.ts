import { expect, test } from "@playwright/test";
import { ORIGIN, login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("online payments: the owner turns on card payments; the customer pays part of an invoice; it's recorded", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // Settings -> Payments: card on with a 3.1% fee, ACH on with 1.1% capped at $5.
  await page.goto("/settings?section=payments");
  const s = page.getByRole("region", { name: "Bulldog Remodel Group payments" });
  await expect(s.getByRole("note", { name: "Payment provider" })).toContainText("Stripe: test stand-in");
  await s.getByLabel("Card payments on").check();
  await s.getByLabel("Card convenience fee (%)").fill("3.1");
  await s.getByLabel("ACH payments on").check();
  await s.getByLabel("ACH convenience fee (%)").fill("1.1");
  await s.getByLabel("Max ACH fee ($)").fill("5");
  const invoiceDefaults = s.getByRole("group", { name: "Invoice defaults" });
  await invoiceDefaults.getByLabel("Allow card payment").check();
  await invoiceDefaults.getByLabel("Allow bank (ACH) payment").check();
  await s.getByRole("button", { name: "Save" }).click();
  await expect(s.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/settings-payments.png`, fullPage: true });

  // A $1,000 invoice, sent.
  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(`Fence ${stamp}`);
  await page.getByLabel("Contract price ($)").fill("1000");
  await page.getByRole("button", { name: "Create job" }).click();
  await page.getByRole("button", { name: "New invoice" }).click();
  await expect(page.getByRole("heading", { name: /^BRG-INV-\d+$/ })).toBeVisible();
  await page.getByLabel("Percent of contract").fill("100");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole("button", { name: "Get a link to send" }).click();
  const link = (await page.getByText(/\/i\/[\w-]+$/).textContent())!;
  await expect(page.getByRole("region", { name: "Online payment" }).getByLabel("Allow card payment")).toBeChecked();

  // The customer pays $400 by card: $12.40 fee on top.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await expect(c.getByRole("region", { name: "Payment requested" })).toContainText("A payment of $1,000.00 is due");
  await c.getByRole("button", { name: "Pay with Card" }).click();
  const pay = c.getByRole("region", { name: "Pay this invoice" });
  await expect(pay.getByLabel("Card")).toBeChecked();
  // Too much, or nothing, is caught while typing: no Pay button to press.
  await pay.getByLabel("Amount to pay ($)").fill("5000");
  await expect(pay.getByText("The most you can pay here is $1,000.00")).toBeVisible();
  await expect(pay.getByRole("button", { name: /^Pay/ })).toBeDisabled();
  await pay.getByLabel("Amount to pay ($)").fill("0");
  await expect(pay.getByRole("button", { name: /^Pay/ })).toBeDisabled();
  await pay.getByLabel("Amount to pay ($)").fill("400");
  await expect(pay.getByTestId("pay-total")).toHaveText("$400.00 + $12.40 fee = $412.40");
  await pay.getByLabel("Bank account (ACH)").check();
  await expect(pay.getByTestId("pay-total")).toHaveText("$400.00 + $4.40 fee = $404.40");
  await pay.getByLabel("Card").check();
  if (shots) await c.screenshot({ path: `${shots}/invoice-pay-box.png`, fullPage: true });
  await pay.getByRole("button", { name: "Pay $412.40" }).click();
  await expect(c.getByRole("heading", { name: "Test checkout" })).toBeVisible();
  await expect(c.getByText("$412.40")).toBeVisible();
  await c.getByRole("button", { name: "Pay (test)" }).click();
  await expect(c.getByRole("status")).toContainText("Your payment of $412.40 went through");
  await expect(c.getByRole("status")).not.toContainText("receipt is on its way");
  if (shots) await c.screenshot({ path: `${shots}/invoice-paid-online.png`, fullPage: true });
  expect(c.url()).toContain("/i/");

  // The office sees it on the invoice: $400 by card online, the fee noted, $600 owed.
  await page.reload();
  await expect(page.getByText("$600.00 owed")).toBeVisible();
  await expect(page.getByRole("listitem", { name: "Payment of $400.00" })).toContainText("Card online");
  await expect(page.getByRole("listitem", { name: "Payment of $400.00" })).toContainText("+ $12.40 fee paid by the customer");
  await expect(page.getByRole("list", { name: "Online payment attempts" })).toContainText("Paid");
  if (shots) await page.screenshot({ path: `${shots}/invoice-office-online.png`, fullPage: true });

  // The owner refunds $100 of it: owed again.
  await page.getByRole("listitem", { name: "Payment of $400.00" }).getByRole("button", { name: "Refund" }).click();
  const r = page.getByRole("dialog", { name: "Refund the $400.00 online payment" });
  await r.getByLabel("Amount to refund ($)").fill("100");
  await r.getByRole("button", { name: "Refund" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("$700.00 owed")).toBeVisible();
  await expect(page.getByRole("listitem", { name: "Payment of $400.00" })).toContainText("Refunded $100.00");
  await ctx.close();
});

test("Approve & Pay: the customer signs the proposal and pays the deposit by card", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  await page.goto("/settings?section=payments");
  const s = page.getByRole("region", { name: "Bulldog Remodel Group payments" });
  await s.getByLabel("Card payments on").check();
  await s.getByLabel("Card convenience fee (%)").fill("3");
  await s.getByRole("group", { name: "Proposal deposit defaults" }).getByLabel("Accept deposit by card").check();
  await s.getByRole("button", { name: "Save" }).click();
  await expect(s.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  // A $4,000 proposal (50% deposit); this one waives the card fee on its deposit.
  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Morgan ${stamp}`);
  await d.getByLabel("Project name").fill(`Patio ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Pavers");
  await page.getByRole("dialog").getByLabel("Price ($)").fill("4000");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Pavers/ })).toBeVisible();
  await page.getByText("How the customer can pay the deposit").click();
  const dep = page.getByRole("form", { name: "Deposit payment options" });
  await dep.getByLabel("Waive the card fee").check();
  await dep.getByLabel(/Use the Settings/).uncheck();
  await dep.getByRole("button", { name: "Save" }).click();
  await expect(dep.getByRole("status")).toHaveText("Saved");
  await page.getByRole("button", { name: "Send: copy the link" }).click();
  const link = (await page.getByText(/\/q\/[\w-]+$/).textContent())!.replace(/^Link( copied)?: /, "");

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await c.getByRole("button", { name: "Approve" }).last().click();
  const a = c.getByRole("dialog", { name: "Approve proposal" });
  await a.getByRole("button", { name: "Type", exact: true }).click();
  await a.getByLabel(/I accept this proposal/).check();
  await a.getByLabel(/I agree to sign electronically/).check();
  await a.getByRole("button", { name: "Approve, sign and pay deposit" }).click();
  const pay = c.getByRole("region", { name: "Pay your deposit" });
  await expect(pay.getByTestId("pay-total")).toHaveText("$2,000.00, no fee");
  if (shots) await c.screenshot({ path: `${shots}/approve-and-pay.png`, fullPage: true });
  await pay.getByRole("button", { name: "Pay $2,000.00" }).click();
  await c.getByRole("button", { name: "Pay (test)" }).click();
  await expect(c.getByRole("status").first()).toContainText("Your payment of $2,000.00 went through");
  await expect(c.getByRole("region", { name: "Pay your deposit" })).toHaveCount(0);
  await ctx.close();
});

test("financing: the widget shows on a sent proposal; Check my rate is logged and listed", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  await page.goto("/settings?section=payments");
  const s = page.getByRole("region", { name: "Bulldog Remodel Group payments" });
  await s.getByLabel("Add the financing widget to proposals").check();
  await s.getByLabel("Your Acorn link").fill("https://acorn.example/apply/bulldog");
  await s.getByLabel("Example rate for the estimate (APR %)").fill("9.99");
  await s.getByLabel("Example term (months)").fill("120");
  await s.getByRole("button", { name: "Save" }).click();
  await expect(s.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Riley ${stamp}`);
  await d.getByLabel("Project name").fill(`Basement ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Finish basement");
  await page.getByRole("dialog").getByLabel("Price ($)").fill("10000");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Finish basement/ })).toBeVisible();
  await page.getByRole("button", { name: "Send: copy the link" }).click();
  const link = (await page.getByText(/\/q\/[\w-]+$/).textContent())!.replace(/^Link( copied)?: /, "");

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await ctx.newPage();
  await c.goto(link);
  const w = c.getByRole("region", { name: "Financing" });
  await expect(w.getByRole("heading")).toHaveText(/From \$[\d,]+\/month/);
  await expect(w).toContainText("Estimate at 9.99% APR for 120 months");
  if (shots) await c.screenshot({ path: `${shots}/financing-widget.png`, fullPage: true });
  const href = await w.getByRole("link", { name: "Check my rate" }).getAttribute("href");
  const go = await page.request.get(`${ORIGIN}${new URL(href!, link).pathname}`, { headers: { host: "go.localhost:3100" }, maxRedirects: 0 });
  expect(go.status()).toBe(303);
  expect(go.headers().location).toBe("https://acorn.example/apply/bulldog");
  await ctx.close();

  await page.goto("/financing");
  await expect(page.getByRole("row", { name: new RegExp(`Riley ${stamp}`) })).toContainText("Opened Check my rate");
  if (shots) await page.screenshot({ path: `${shots}/financing-list.png`, fullPage: true });
});
