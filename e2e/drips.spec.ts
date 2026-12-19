import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_ENV } from "../playwright.config";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("drips: a sequence with a drip on a stage, a deal entering the stage starts it, stop and restart; opt-outs, the Status filter and the unsubscribe page", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();
  const seqName = `Hold Nudge ${stamp}`;

  await page.getByRole("link", { name: "Drips", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Drips" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Pipelines" });
  await expect(tabs.getByRole("link", { name: "Sales Pipeline" })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: "Jobs Pipeline" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Drips on" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("navigation", { name: "Pipeline Stages" }).getByRole("link", { name: /On Hold/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "On Hold" })).toBeVisible();

  // + Add Sequence: the first of the stage is its default.
  await page.getByRole("button", { name: "+ Add Sequence" }).click();
  await page.getByRole("dialog", { name: "Add Sequence" }).getByLabel("Sequence name").fill(seqName);
  await page.getByRole("dialog", { name: "Add Sequence" }).getByRole("button", { name: "Save" }).click();
  const card = page.getByRole("article", { name: seqName });
  await expect(card.getByText("Default")).toBeVisible();
  await expect(card.getByText("Trigger:")).toContainText("Deal enters On Hold");

  // + Add Drip: send immediately, email and text, with keywords and a preview.
  await card.getByRole("button", { name: "+ Add Drip" }).click();
  const d = page.getByRole("dialog", { name: "Add Drip" });
  await d.getByLabel("Drip name").fill("Check in");
  await d.getByText("Send immediately").click();
  await d.getByText("Both", { exact: true }).click();
  await d.getByLabel("Subject").fill("Still thinking it over, {first-name}?");
  await d.getByLabel("Email message").fill("Hi {first-name}, just checking in about {deal-name}.");
  await d.getByLabel("Text message").fill("Hi {first-name}, {company-name} checking in.");
  await d.getByRole("button", { name: "Preview" }).click();
  await expect(d.getByRole("region", { name: "Preview" })).toContainText("Still thinking it over, Jordan?");
  await expect(d.getByRole("region", { name: "Preview" })).toContainText("just checking in about Kitchen remodel");
  if (shots) await page.screenshot({ path: `${shots}/drip-edit.png` });
  await d.getByRole("button", { name: "Save" }).click();
  const drip = card.getByRole("listitem", { name: "Check in" });
  await expect(drip).toContainText("Send email and text immediately after trigger");
  await expect(drip).toContainText("Not sent yet");

  // Edit: email only, 2 days after.
  await drip.getByRole("button", { name: "Edit" }).click();
  const e = page.getByRole("dialog", { name: "Edit Drip" });
  await e.getByText("Wait then send").click();
  await e.getByLabel("Wait", { exact: true }).fill("2");
  await e.getByLabel("Wait unit").selectOption("days");
  await e.getByText("Email", { exact: true }).click();
  await e.getByRole("button", { name: "Save" }).click();
  await expect(drip).toContainText("Send email 2 Days after trigger");
  await expect(page.getByRole("navigation", { name: "Pipeline Stages" }).getByRole("link", { name: /On Hold/ })).toContainText(/\d+ sequences? · \d+ drips?/);
  if (shots) await page.screenshot({ path: `${shots}/drips.png`, fullPage: true });

  // A deal moved to On Hold starts the default sequence.
  await page.goto("/sales/list");
  await page.getByRole("button", { name: "New Lead" }).click();
  const nl = page.getByRole("dialog", { name: "New lead" });
  await nl.getByLabel("Deal name").fill(`Porch ${stamp}`);
  await nl.getByLabel("Customer name").fill(`Drew ${stamp}`);
  await nl.getByLabel("Phone").fill("513-555-0172");
  await nl.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Porch ${stamp}` })).toBeVisible();
  const panel = page.getByRole("region", { name: "Drip" });
  await expect(panel).toContainText("No drip on this deal");
  await page.getByLabel(`Move Porch ${stamp}`).selectOption("on_hold");
  await expect(panel).toContainText(`${seqName} · running`);
  await expect(panel).toContainText(/Due .*: Check in/);

  page.once("dialog", (x) => x.accept());
  await panel.getByRole("button", { name: "Stop drip" }).click();
  await expect(panel).toContainText(/stopped \(Stopped by/);
  await panel.getByRole("button", { name: "Start drip" }).click();
  await page.getByRole("dialog", { name: "Start drip" }).getByRole("button", { name: "Start" }).click();
  await expect(panel).toContainText(`${seqName} · running`);

  // Opt-outs on the contact.
  await page.getByRole("link", { name: `Drew ${stamp}` }).first().click();
  await expect(page).toHaveURL(/\/customers\/[\w]+/);
  const customerId = new URL(page.url()).pathname.split("/")[2]!;
  const opt = page.getByRole("region", { name: "Opt-outs" });
  await expect(opt).toContainText("Gets drips, blasts, reminders, emails and texts.");
  await opt.getByRole("button", { name: "Edit opt-outs" }).click();
  await page.getByRole("dialog", { name: "Opt-outs" }).getByLabel("Opt out of drips").check();
  await page.getByRole("dialog", { name: "Opt-outs" }).getByRole("button", { name: "Save" }).click();
  await expect(opt).toContainText("No drips");

  // Contact list: Status filter.
  await page.goto("/customers");
  const filter = page.getByRole("form", { name: "Filter contacts" });
  await filter.getByLabel("Status").selectOption("drips_off");
  await filter.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByRole("link", { name: `Drew ${stamp}` })).toBeVisible();

  // The customer's unsubscribe page (go. host).
  const sig = createHmac("sha256", E2E_ENV.AUTH_SECRET).update(`unsub:${customerId}:bulldog`).digest("base64url").slice(0, 32);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const c = await ctx.newPage();
  await c.goto(`http://go.localhost:3100/u/${customerId}.bulldog.${sig}`);
  await expect(c.getByRole("heading", { name: "Do you want to unsubscribe?" })).toBeVisible();
  await c.getByRole("button", { name: "Open menu" }).click();
  await expect(c.getByRole("dialog").getByRole("link", { name: "Email Settings" })).toHaveAttribute("aria-current", "page");
  await c.getByRole("dialog").getByRole("button", { name: "Close menu" }).last().click();
  // Drips are off but newsletters aren't, so marketing still reads Subscribed until switched.
  const marketing = c.getByRole("switch", { name: "Unsubscribe from marketing emails" });
  await expect(marketing).toHaveAttribute("aria-checked", "false");
  await marketing.click();
  await c.getByRole("button", { name: "Save Settings" }).click();
  await expect(c.getByRole("status")).toHaveText("Your settings are saved. Thank you.");
  if (shots) await c.screenshot({ path: `${shots}/unsubscribe.png` });
  await c.goto(`http://go.localhost:3100/u/${customerId}.bulldog.${sig.slice(0, -2)}xx`);
  await expect(c.getByRole("heading", { name: "Link not found" })).toBeVisible();
  await ctx.close();
  await page.goto(`/customers/${customerId}`);
  await expect(page.getByRole("region", { name: "Opt-outs" })).toContainText("No blasts");

  // Settings -> Automatic messages has the company switch.
  await page.goto("/settings?section=auto");
  await expect(page.getByRole("region", { name: "Bulldog Remodel Group automatic messages" }).getByRole("switch", { name: "Drips" })).toHaveAttribute("aria-checked", "true");
  const auto = page.getByRole("region", { name: "Bulldog Remodel Group automatic messages" });
  const appt = auto.getByRole("listitem", { name: "Appointment reminders" });
  await expect(appt.getByRole("switch", { name: "Appointment reminders" })).toHaveAttribute("aria-checked", "false");
  await expect(appt).toContainText("24 hours before, by email and text");
  await appt.getByRole("button", { name: "Timing" }).click();
  const t = page.getByRole("dialog", { name: "Appointment reminders: timing" });
  await t.getByLabel("Hours before").fill("2");
  await t.getByLabel("Text").uncheck();
  await t.getByRole("button", { name: "Save" }).click();
  await expect(appt).toContainText("2 hours before, by email");
  await expect(auto.getByRole("listitem", { name: "Review requests" })).toContainText("No review link yet");
  await appt.getByRole("switch", { name: "Appointment reminders" }).click();
  await expect(appt.getByRole("switch", { name: "Appointment reminders" })).toHaveAttribute("aria-checked", "true");
  if (shots) await page.screenshot({ path: `${shots}/auto-messages.png`, fullPage: true });
  await appt.getByRole("switch", { name: "Appointment reminders" }).click();
  await expect(appt.getByRole("switch", { name: "Appointment reminders" })).toHaveAttribute("aria-checked", "false");

  // Clean up so other tests' deals don't start this sequence.
  await page.goto("/drips?board=deal&stage=on_hold");
  page.once("dialog", (x) => x.accept());
  await page.getByRole("article", { name: seqName }).getByRole("button", { name: `Delete ${seqName}` }).click();
  await expect(page.getByRole("article", { name: seqName })).toHaveCount(0);
});
