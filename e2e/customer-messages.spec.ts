import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("change requests answered and the updated proposal sent; the job's start date and a moved estimate told to the customer", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const stamp = Date.now();
  const name = `Robin ${stamp}`;
  const email = `robin${stamp}@example.test`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");
  const d = page.getByRole("dialog");

  await page.goto("/settings?section=email");
  const mail = page.getByRole("region", { name: "Bulldog Remodel Group email and texting" });
  await mail.getByLabel("Test email addresses").fill(email);
  await mail.getByLabel("Send customer emails from").fill("Bulldog Remodel Group <hello@bulldog.example>");
  await mail.getByRole("button", { name: "Save" }).click();
  await expect(mail.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  // Both new kinds start off; turn the reply on.
  await page.goto("/settings?section=auto");
  const auto = page.getByRole("region", { name: "Bulldog Remodel Group automatic messages" });
  const replies = auto.getByRole("listitem", { name: "Change request replies" });
  await expect(auto.getByRole("listitem", { name: "Financing updates" }).getByRole("switch")).not.toBeChecked();
  await replies.getByRole("switch").click();
  await expect(replies.getByRole("switch")).toBeChecked();
  if (shots) await page.screenshot({ path: `${shots}/msg-auto-settings.png`, fullPage: true });

  // A sent proposal.
  await page.goto("/quotes?new=1");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(name);
  await d.getByLabel("Email").fill(email);
  await d.getByLabel("Project name").fill(`Kitchen ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await d.getByLabel("Name").fill("Cabinets");
  await d.getByLabel("Price ($)").fill("9000");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Cabinets/ })).toBeVisible();
  const quoteUrl = page.url();
  await page.getByRole("button", { name: "Send: copy the link" }).click();
  const link = (await page.getByText(/^Link(?: copied)?: http/).textContent())!.replace(/^Link(?: copied)?: /, "");

  // The customer asks for a change.
  const customer = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  await customer.goto(link);
  await customer.getByRole("button", { name: "Request changes" }).first().click();
  await customer.getByRole("dialog").getByRole("textbox").fill("Darker cabinets please");
  await customer.getByRole("dialog").getByRole("button", { name: /^Send/ }).click();
  await expect(customer.getByRole("dialog")).toBeHidden();
  const note = customer.getByRole("region", { name: "Your change requests" });
  await expect(note).toContainText("Change request sent");

  // The office sees it at the top, confirms it (DripJobs' Confirm), then sends the updated proposal, which resolves it.
  await page.goto(quoteUrl);
  const asked = page.getByRole("region", { name: "Changes requested" });
  await expect(asked).toContainText("Darker cabinets please");
  await asked.getByRole("button", { name: /^Confirm change request/ }).click();
  await expect(asked.getByRole("list", { name: "Change requests" })).toContainText("Confirmed");
  // The office is told straight away whether the customer got an email.
  await expect(page.getByRole("status").filter({ hasText: "Change request confirmed." })).toContainText(/The customer was (emailed|not emailed)/);
  await customer.reload();
  await expect(note).toContainText("We're working on your change request");
  await note.getByRole("button", { name: "See Your Change Requests" }).click();
  await expect(customer.getByRole("dialog", { name: "Your Change Requests" })).toContainText("Darker cabinets please");
  await expect(customer.getByRole("dialog").getByRole("button", { name: "Create Additional Change Request" })).toBeVisible();
  if (shots) await customer.screenshot({ path: `${shots}/customer-change-requests.png`, fullPage: true });
  await customer.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  if (shots) await page.screenshot({ path: `${shots}/msg-changes-requested.png`, fullPage: true });
  await asked.getByRole("button", { name: "Email updated proposal" }).click();
  await expect(d.getByLabel("Message")).toHaveValue(/We have updated the proposal/);
  await d.getByLabel("Attach the PDF").uncheck();
  await d.getByRole("button", { name: "Send" }).click();
  await expect(d).toBeHidden();
  await expect(asked).toBeHidden();
  await customer.reload();
  await expect(note).toContainText("Your change request has been resolved");

  // Approved: the job gets a date and the customer is told; then a new date is offered.
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await d.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by/ })).toBeVisible();
  await page.getByRole("link", { name: /^Job BRG-/ }).click();
  await page.waitForURL(/\/jobs\//);
  const jobUrl = page.url().split("?")[0]!;
  await page.goto(`${jobUrl}?tab=schedule`);
  const tell = page.getByRole("region", { name: "Tell the customer" });
  await expect(tell).toContainText("start date first");
  await page.getByRole("button", { name: "+ Add to schedule" }).click();
  await d.getByLabel("First day").fill("2031-06-03");
  await d.getByLabel("Last day").fill("2031-06-05");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(d).toBeHidden();
  await tell.getByRole("button", { name: "Email start date" }).click();
  await expect(d.getByLabel("Message")).toHaveValue(/tentatively scheduled for Tuesday, June 3/);
  await d.getByRole("button", { name: "Send" }).click();
  await expect(d).toBeHidden();
  await expect(tell.getByRole("list", { name: "Messages sent" })).toContainText(email);
  await expect(tell.getByRole("button", { name: "Email new start date" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/msg-job-date.png`, fullPage: true });

  // An estimate visit that moves: the tick sends the re-scheduled email.
  await page.goto("/appointments?date=2031-05-01");
  await page.getByRole("button", { name: /New Appointment/ }).click();
  await page.getByRole("menuitem", { name: "On-Site Estimate" }).click();
  await d.getByLabel("Find the contact").fill(name);
  await d.getByRole("radio", { name: new RegExp(name) }).check();
  await d.getByLabel("Deal Name").fill(`Bath ${stamp}`);
  await d.getByLabel("Scheduled Date").fill("2031-05-21");
  await d.getByLabel("Start Time").fill("09:00");
  await d.getByRole("button", { name: "Schedule" }).click();
  await page.getByLabel("Wed, May 21", { exact: true }).getByRole("link").filter({ hasText: name }).click();
  await page.waitForURL(/\/sales\//);
  await page.getByRole("button", { name: "Change appointment" }).click();
  await d.getByLabel("Date", { exact: true }).fill("2031-05-22");
  await d.getByLabel("Send Email").check();
  if (shots) await d.screenshot({ path: `${shots}/msg-change-appointment.png` });
  await d.getByRole("button", { name: "Save appointment" }).click();
  await expect(d).toBeHidden();

  // All of it is on the contact's Emails tab.
  await page.getByRole("link", { name }).first().click();
  await page.waitForURL(/\/customers\//);
  await page.goto(`${page.url().split("?")[0]}?tab=emails`);
  for (const subject of ["We got your comments", "Your updated proposal", "Your project with", "Your On-Site Estimate has a new time"]) await expect(page.getByText(subject).first()).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/msg-contact-emails.png`, fullPage: true });
});
