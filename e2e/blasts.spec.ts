import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("blasts: start a text blast to a tagged contact, preview, schedule it, cancel, duplicate and delete", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();
  const tag = `blast${stamp}`;
  const name = `Blair ${stamp}`;

  // A contact with a tag only this test uses.
  await page.goto("/customers");
  await page.getByRole("button", { name: "+ Add Contact" }).click();
  const c = page.getByRole("dialog", { name: "Add customer" });
  await c.getByLabel("Name").fill(name);
  await c.getByLabel("Mobile phone").fill("513-555-0173");
  await c.getByLabel("Tags, separated by commas").fill(tag);
  await c.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

  // Menu -> Blast: empty state or list, + Start Blast.
  await page.getByRole("link", { name: "Blast", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Blasts" })).toBeVisible();
  await page.getByRole("button", { name: "+ Start Blast" }).first().click();
  const d = page.getByRole("dialog", { name: "Start Blast" });
  await d.getByLabel("Blast name").fill(`Fall offer ${stamp}`);
  await d.getByLabel("Tag").fill(tag);
  await d.getByText("Text", { exact: true }).click();
  await d.getByLabel("Text message").fill("Hi ");
  await d.getByText("Keywords (click to insert)").click();
  await d.getByRole("button", { name: "{first-name}" }).click();
  await d.getByRole("button", { name: "Preview" }).click();
  await expect(d.getByRole("region", { name: "Preview" })).toContainText("Hi Jordan");
  await d.getByRole("button", { name: "Save draft" }).click();

  await expect(page.getByRole("heading", { level: 1, name: `Fall offer ${stamp}` })).toBeVisible();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  const who = page.getByRole("region", { name: "Audience" });
  await expect(who).toContainText(`Tag ${tag}`);
  await expect(who).toContainText("1 contact match · 1 can get the text");
  await expect(who).toContainText(name);
  await expect(page.getByRole("region", { name: "Message" })).toContainText("Hi {first-name}");

  // Edit the message.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const e = page.getByRole("dialog", { name: "Edit blast" });
  await e.getByLabel("Text message").fill("Hi {first-name}, 10% off fall projects this month.");
  await e.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("region", { name: "Message" })).toContainText("10% off fall projects");
  if (shots) await page.screenshot({ path: `${shots}/blast-draft.png`, fullPage: true });

  // Schedule it: the list is fixed and waits for its time.
  await page.getByRole("button", { name: "Schedule" }).click();
  const s = page.getByRole("dialog", { name: "Schedule blast" });
  await s.getByRole("button", { name: "Schedule" }).click();
  await expect(page.getByText("Scheduled", { exact: true })).toBeVisible();
  const rec = page.getByRole("region", { name: "Recipients" });
  await expect(rec.getByRole("row", { name: new RegExp(name) })).toContainText("Waiting");

  // Cancel: what has not gone is skipped.
  page.once("dialog", (dlg) => dlg.accept());
  await page.getByRole("button", { name: "Cancel blast" }).click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(rec.getByRole("row", { name: new RegExp(name) })).toContainText("Blast cancelled");

  // The list shows it.
  await page.getByRole("link", { name: "← Blasts" }).click();
  const row = page.getByRole("row", { name: new RegExp(`Fall offer ${stamp}`) });
  await expect(row).toContainText("Cancelled");
  await expect(row).toContainText(`Tag ${tag}`);
  if (shots) await page.screenshot({ path: `${shots}/blasts.png`, fullPage: true });

  // Duplicate makes a new draft; delete both.
  await row.getByRole("link").click();
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Fall offer ${stamp} (copy)` })).toBeVisible();
  page.once("dialog", (dlg) => dlg.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Blasts" })).toBeVisible();
  await page.getByRole("row", { name: new RegExp(`Fall offer ${stamp}`) }).getByRole("link").click();
  page.once("dialog", (dlg) => dlg.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Blasts" })).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(`Fall offer ${stamp}`) })).toHaveCount(0);
});
