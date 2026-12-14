import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("Bulldog email: test mode, templates, send now and later, notifications", async ({ page }) => {
  test.setTimeout(150_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // Email and texting: Bulldog is in test mode; add a test address and a sender.
  await page.goto("/settings?section=email");
  const bulldog = page.getByRole("region", { name: "Bulldog Remodel Group email and texting" });
  await expect(bulldog.getByText("Test mode: only the test addresses")).toBeVisible();
  await expect(page.getByRole("region", { name: /Degree of Comfort email and texting/ }).getByText("Live: customers get emails and texts")).toBeVisible();
  await bulldog.getByLabel("Test email addresses").fill("me@example.test");
  await bulldog.getByLabel("Send customer emails from").fill("Bulldog Remodel Group <hello@bulldog.example>");
  await bulldog.getByLabel("Reply email").fill("office@bulldog.example");
  await bulldog.getByRole("button", { name: "Save" }).click();
  await expect(bulldog.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/settings-email.png`, fullPage: true });

  // Message templates: change the proposal email subject.
  await page.goto("/settings?section=templates");
  const tpl = page.getByRole("region", { name: "Bulldog Remodel Group message templates" });
  await tpl.getByLabel("Template to edit").selectOption({ label: "Proposal Email" });
  await tpl.getByLabel("Subject").fill("Proposal {proposal-number} for {first-name}");
  await tpl.getByRole("button", { name: "Save" }).click();
  await expect(tpl.getByRole("option", { name: "Proposal Email (edited)" })).toBeAttached();
  await expect(tpl.getByRole("button", { name: "Restore default" })).toBeVisible();
  await expect(tpl.getByText(/Keywords: .*\{view-quote-button\}/)).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/settings-templates.png`, fullPage: true });

  // Notifications: company switches (owner) and my own choices.
  await page.goto("/settings?section=alerts");
  await expect(page.getByRole("region", { name: "Bulldog Remodel Group notifications" }).getByLabel("Proposal viewed (Bulldog Remodel Group)")).toBeChecked();
  const mine = page.getByRole("region", { name: "My notifications" });
  await mine.getByLabel("Proposal accepted: email").check();
  await mine.getByRole("button", { name: "Save" }).click();
  await expect(mine.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "My notifications" }).getByLabel("Proposal accepted: email")).toBeChecked();
  if (shots) await page.screenshot({ path: `${shots}/settings-notifications.png`, fullPage: true });

  // A proposal for a customer with an email.
  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Jordan ${stamp}`);
  await d.getByLabel("Email").fill(`jordan${stamp}@customer.example`);
  await d.getByLabel("Project name").fill(`Porch ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Porch boards");
  await page.getByRole("dialog").getByLabel("Price ($)").fill("4000");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Porch boards/ })).toBeVisible();

  // Email it: the template is filled in; the real customer is refused in test mode.
  await page.getByRole("button", { name: "Email proposal" }).click();
  const send = page.getByRole("dialog", { name: "Email the proposal" });
  await expect(send.getByLabel("To (email)")).toHaveValue(`jordan${stamp}@customer.example`);
  await expect(send.getByLabel("Subject")).toHaveValue(new RegExp(`^Proposal BRG-P-\\d+ for Jordan$`));
  await expect(send.getByLabel("Message")).toHaveValue(/\{view-quote-button\}/);
  await expect(send.getByRole("note", { name: "Before you send" })).toContainText("Test mode: only me@example.test can get it");
  await expect(send.getByLabel("Attach the PDF")).toBeChecked();
  if (shots) await page.screenshot({ path: `${shots}/send-email-dialog.png`, fullPage: true });
  await send.getByRole("button", { name: "Send" }).click();
  await expect(send.getByRole("alert")).toContainText("Bulldog is in test mode");
  await send.getByLabel("To (email)").fill("me@example.test");
  await send.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const log = page.getByRole("list", { name: "Messages sent" });
  await expect(log.getByRole("listitem").first()).toContainText("Email to me@example.test");
  await expect(log.getByRole("listitem").first()).toContainText("Sent");
  await expect(page.getByText("Pending", { exact: true }).first()).toBeVisible();

  // Schedule one for tomorrow, then cancel it.
  await page.getByRole("button", { name: "Email proposal" }).click();
  const later = page.getByRole("dialog", { name: "Email the proposal" });
  await later.getByLabel("To (email)").fill("me@example.test");
  await later.getByLabel("Send later").check();
  await expect(later.getByLabel("Send at (Eastern time)")).toHaveValue(/T08:00$/);
  await later.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(log.getByRole("listitem").first()).toContainText("Scheduled");
  if (shots) await page.screenshot({ path: `${shots}/send-log.png`, fullPage: true });
  page.once("dialog", (dlg) => dlg.accept());
  await log.getByRole("button", { name: "Cancel" }).click();
  await expect(log.getByRole("listitem").first()).toContainText("Cancelled");
});

test("Bulldog payments: ask for a progress payment, email a receipt when it's recorded", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");

  // Sender + test address (this test can run on its own).
  await page.goto("/settings?section=email");
  const bulldog = page.getByRole("region", { name: "Bulldog Remodel Group email and texting" });
  await bulldog.getByLabel("Test email addresses").fill("me@example.test");
  await bulldog.getByLabel("Send customer emails from").fill("Bulldog Remodel Group <hello@bulldog.example>");
  await bulldog.getByRole("button", { name: "Save" }).click();
  await expect(bulldog.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  // A job whose customer email is the test address, and a $5,000 invoice.
  await page.goto("/jobs/new");
  await page.getByLabel("Job name").fill(`Deck ${stamp}`);
  await page.getByLabel("Customer", { exact: true }).fill(`Robin ${stamp}`);
  await page.getByLabel("Customer email").fill("me@example.test");
  await page.getByLabel("Contract price ($)").fill("5000");
  await page.getByRole("button", { name: "Create job" }).click();
  await page.getByRole("button", { name: "New invoice" }).click();
  await expect(page.getByRole("heading", { name: /^BRG-INV-\d+$/ })).toBeVisible();
  await page.getByLabel("Percent of contract").fill("100");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();

  // Ask for $2,000 of it.
  const ask = page.getByRole("region", { name: "Payment request" });
  await ask.getByRole("button", { name: "Email payment request" }).click();
  const d = page.getByRole("dialog", { name: "Email the payment request" });
  await expect(d.getByLabel("Amount to ask for ($)", { exact: true })).toHaveValue("5000.00");
  await expect(d.getByLabel("Message")).toHaveValue(/progress payment in the amount of: \{payment-request-amount\}/);
  await d.getByLabel("Amount to ask for ($)", { exact: true }).fill("2000");
  if (shots) await page.screenshot({ path: `${shots}/payment-request-dialog.png`, fullPage: true });
  await d.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(ask.getByRole("list", { name: "Messages sent" }).getByRole("listitem").first()).toContainText("Email to me@example.test");

  // Record a payment with "Email a receipt" on: the receipt shows under the payment.
  const form = page.getByRole("form", { name: "Record a payment" });
  await expect(form.getByLabel("Email a receipt to me@example.test")).toBeChecked();
  await form.getByLabel("Amount ($)").fill("2000");
  await form.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("$3,000.00 owed")).toBeVisible();
  const paid = page.getByRole("listitem", { name: "Payment of $2,000.00" });
  await expect(paid.getByRole("list", { name: "Messages sent" })).toContainText("Email to me@example.test");
  await expect(paid.getByRole("list", { name: "Messages sent" })).toContainText("Sent");
  await expect(paid.getByRole("button", { name: "Email receipt" })).toBeVisible();

  // Mark the $2,000 request paid: a second payment, and the balance drops to $1,000.
  await ask.getByRole("button", { name: "Mark as paid" }).click();
  const mp = page.getByRole("dialog", { name: "Mark the $2,000.00 request paid" });
  await mp.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("$1,000.00 owed")).toBeVisible();
  await expect(ask.getByRole("list", { name: "Messages sent" })).toContainText("Paid · Sent");
  if (shots) await page.screenshot({ path: `${shots}/payment-receipt.png`, fullPage: true });
});
