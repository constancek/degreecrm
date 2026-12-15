import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("appointments: a Site Visit for a new contact, change and delete it; an On-Site Estimate makes a deal; filters; the contact's tabs", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();
  const who = `Vera ${stamp}`;

  await page.getByRole("link", { name: "Appointments", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Appointments" })).toBeVisible();
  await page.goto("/appointments?date=2031-05-01");
  await expect(page.getByText("May 2031")).toBeVisible();

  // New Appointment ▾ lists the 7 event types.
  await page.getByRole("button", { name: /New Appointment/ }).click();
  await expect(page.getByRole("menu", { name: "Event types" }).getByRole("menuitem")).toHaveText([
    "On-Site Estimate",
    "Site Visit",
    "Project Walkthrough",
    "Scope Clarification",
    "Punch-Out",
    "Quality Control",
    "Payment Collection",
  ]);
  await page.getByRole("menuitem", { name: "Site Visit" }).click();
  const d = page.getByRole("dialog", { name: "New Site Visit" });
  await expect(d.getByRole("radio", { name: "Individual Customer" })).toBeChecked();
  await d.getByRole("radio", { name: "New contact" }).check();
  await d.getByLabel("First Name").fill("Vera");
  await d.getByLabel("Last Name").fill(String(stamp));
  await d.getByLabel("Phone").fill("513-555-0190");
  await expect(d.getByRole("radio", { name: "Mint" })).toBeChecked();
  await d.getByRole("radio", { name: "Gold" }).check({ force: true });
  await d.getByLabel("Date").fill("2031-05-06");
  await d.getByLabel("Start Time").fill("13:00");
  await expect(d.getByLabel("End Time")).toHaveValue("14:00");
  await d.getByLabel("Street").fill("12 Sample Rd");
  await d.getByLabel("City").fill("Mason");
  await d.getByLabel("State").fill("OH");
  await d.getByLabel("Appointment Details").fill("Check the porch");
  await d.getByLabel("Send SMS").check();
  await expect(d.getByLabel("SMS Message")).toHaveValue(/\{appointment-date\}/);
  if (shots) await page.screenshot({ path: `${shots}/appointment-form.png`, fullPage: true });
  await d.getByRole("button", { name: "Save" }).click();

  // Back on the calendar: saved, the text refused in test mode, the chip on May 6.
  await expect(page.getByRole("status")).toContainText("Site Visit scheduled.");
  await expect(page.getByRole("status")).toContainText("Text not sent:");
  const may6 = page.getByLabel("Tue, May 6", { exact: true });
  const chip = may6.getByRole("link").filter({ hasText: `${who} - Site Visit` });
  await expect(chip).toContainText("01:00 PM - 02:00 PM");

  // An On-Site Estimate for the same contact: a deal in Estimate Scheduled.
  await page.getByRole("button", { name: /New Appointment/ }).click();
  await page.getByRole("menuitem", { name: "On-Site Estimate" }).click();
  const e = page.getByRole("dialog", { name: "New On-Site Estimate" });
  await e.getByLabel("Find the contact").fill(who);
  await e.getByRole("radio", { name: new RegExp(who) }).check();
  await e.getByLabel("Deal Name").fill(`Porch ${stamp}`);
  await e.getByLabel("Scheduled Date").fill("2031-05-07");
  await e.getByLabel("Start Time").fill("09:00");
  await expect(e.getByText("a deal will be created in Estimate Scheduled")).toBeVisible();
  await e.getByRole("button", { name: "Schedule" }).click();
  await expect(page.getByRole("status")).toContainText("deal created in Estimate Scheduled");
  const estimate = page.getByLabel("Wed, May 7", { exact: true }).getByRole("link").filter({ hasText: `${who} - On-Site Estimate` });
  await expect(estimate).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/appointments-month.png` });

  // Filters: one event type at a time.
  await page.getByLabel("Event type").selectOption("Site Visit");
  await expect(estimate).toHaveCount(0);
  await expect(chip).toBeVisible();
  await page.getByLabel("Event type").selectOption("");
  await page.getByRole("link", { name: "3 Days" }).click();
  await expect(page.getByRole("region", { name: "Appointments for 3 days" })).toBeVisible();
  await page.goto("/appointments?view=3day&date=2031-05-06");
  const days = page.getByRole("region", { name: "Appointments for 3 days" });
  await expect(days.getByLabel("Tue, May 6", { exact: true })).toContainText("Site Visit, 01:00 PM - 02:00 PM");
  await expect(days.getByLabel("Tue, May 6", { exact: true })).toContainText("12 Sample Rd, Mason, OH");

  await days.getByLabel("Wed, May 7", { exact: true }).getByRole("link").filter({ hasText: "On-Site Estimate" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Porch ${stamp}` })).toBeVisible();
  await expect(page.getByTestId("deal-stage")).toHaveText("Estimate Scheduled");

  // The Site Visit: change the time, then delete it.
  await page.goto("/appointments?date=2031-05-01");
  await chip.click();
  await expect(page.getByRole("heading", { level: 1, name: "Site Visit" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Appointment details" })).toContainText("12 Sample Rd, Mason, OH");
  await expect(page.getByRole("region", { name: "Appointment details" })).toContainText("Gold");
  await expect(page.getByRole("region", { name: "Confirmations" })).toContainText("not sent");
  await page.getByRole("button", { name: "Edit" }).click();
  const ed = page.getByRole("dialog", { name: "Edit appointment" });
  await ed.getByLabel("Start Time").fill("15:00");
  await ed.getByLabel("End Time").fill("16:30");
  await ed.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("region", { name: "Appointment details" })).toContainText("3:00 PM to 4:30 PM");

  // The contact's tabs list both.
  await page.getByRole("link", { name: who }).click();
  await expect(page.getByRole("navigation", { name: "Customer sections" }).getByRole("link")).toHaveText([
    "Information",
    "Deals (1)",
    "Proposals / Jobs (0)",
    "Appointments (2)",
    "Invoices (0)",
    "Payments (0)",
    "Tasks (0 Open)",
    /^Notes \(\d+\)$/,
    "Attachments (0)",
    "Emails (0)",
    "SMS (1)",
  ]);
  await page.getByRole("link", { name: "Appointments (2)" }).click();
  await expect(page.getByRole("region", { name: "Appointments" }).getByRole("link")).toHaveCount(2);
  if (shots) await page.screenshot({ path: `${shots}/contact-appointments.png`, fullPage: true });
  await page.getByRole("link", { name: "Deals (1)" }).click();
  await expect(page.getByRole("listitem", { name: `Porch ${stamp}` })).toContainText("Stage: Estimate Scheduled");
  await page.getByRole("link", { name: "SMS (1)" }).click();
  await expect(page.getByRole("region", { name: "SMS" })).toContainText("not sent");

  await page.getByRole("link", { name: "Appointments (2)" }).click();
  await page.getByRole("region", { name: "Appointments" }).getByRole("link").filter({ hasText: "Site Visit" }).click();
  page.once("dialog", (dlg) => dlg.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("status")).toContainText("Appointment deleted.");
});
