import { expect, test } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

test("businesses and the fuller contact record: create, link a contact, contact settings, filters, bulk archive", async ({ page }) => {
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();
  const legal = `Biz ${stamp} Holdings LLC`;
  const contact = `Pam ${stamp}`;

  // New Business with a new primary contact.
  await page.goto("/businesses");
  await page.getByRole("button", { name: "+ New Business" }).click();
  const dialog = page.getByRole("dialog", { name: "New Business" });
  await dialog.getByRole("textbox", { name: "Legal name" }).fill(legal);
  await dialog.getByLabel("DBA (doing business as)").fill(`Biz ${stamp} Rentals`);
  await dialog.getByLabel("Industry").selectOption("Property Management");
  await dialog.getByLabel("Street", { exact: true }).fill("100 Main St");
  await dialog.getByLabel("City", { exact: true }).fill("Cincinnati");
  await dialog.getByRole("radio", { name: "New contact" }).click();
  await dialog.getByLabel("Contact name").fill(contact);
  await dialog.getByLabel("Contact phone").fill("513-555-0184");
  if (shots) await page.screenshot({ path: `${shots}/business-new.png` });
  await dialog.getByRole("button", { name: "Save business" }).click();
  await expect(page.getByRole("heading", { name: legal })).toBeVisible();
  const contacts = page.getByRole("region", { name: "Contacts" });
  await expect(contacts.getByRole("listitem", { name: contact })).toContainText("Primary");
  await expect(page.getByRole("region", { name: "Business details" })).toContainText(`Biz ${stamp} Rentals`);
  const businessUrl = page.url();
  if (shots) await page.screenshot({ path: `${shots}/business-page.png`, fullPage: true });

  // The list shows it; export the ticked row.
  await page.goto(`/businesses?q=${stamp}`);
  const row = page.getByRole("row", { name: new RegExp(legal) });
  await expect(row).toContainText(contact);
  await expect(row).toContainText("Property Management");
  if (shots) await page.screenshot({ path: `${shots}/business-list.png`, fullPage: true });
  const id = businessUrl.split("/").pop()!;
  const csv = await (await page.request.get(`/businesses/export?id=${id}`)).text();
  expect(csv).toContain(legal);
  expect(csv).toContain(contact);

  // The contact: contact settings, another email, archive.
  await page.goto(businessUrl);
  await contacts.getByRole("link", { name: contact }).click();
  await expect(page.getByRole("link", { name: `Biz ${stamp} Rentals` })).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: `Edit ${contact}` });
  await edit.getByLabel("Contact type").selectOption("builder");
  await edit.getByLabel("Lead source").fill(`Src ${stamp}`);
  await edit.getByLabel("Website").fill("biz.example.com");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  const settings = page.getByRole("region", { name: "Contact settings" });
  await expect(settings).toContainText("Builder");
  await expect(settings).toContainText(`Src ${stamp}`);
  await expect(page.getByRole("link", { name: "biz.example.com" })).toBeVisible();

  await page.getByRole("button", { name: "+ Add email or phone" }).click();
  const add = page.getByRole("dialog", { name: "Add an email or phone number" });
  await add.getByLabel("Email or number").fill(`ap${stamp}@biz.test`);
  await add.getByLabel("Label").fill("Accounts");
  await add.getByRole("button", { name: "Add" }).click();
  await expect(add).toBeHidden();
  await expect(page.getByRole("list", { name: "More emails and phone numbers" })).toContainText("(Accounts)");
  if (shots) await page.screenshot({ path: `${shots}/contact-record.png`, fullPage: true });

  // Contact list: filters, then Bulk actions -> Archive selected.
  await page.goto(`/customers?q=${stamp}&source=${encodeURIComponent(`Src ${stamp}`)}&kind=builder`);
  const crow = page.getByRole("row", { name: new RegExp(contact) });
  await expect(crow).toContainText("Builder");
  await expect(crow).toContainText(`Biz ${stamp} Rentals`);
  await page.goto(`/customers?q=${stamp}&kind=homeowner`);
  await expect(page.getByText("No contacts match.")).toBeVisible();
  // Show Business: only contacts that belong to a business, with a Business column.
  await page.goto(`/customers?q=${stamp}`);
  await page.getByRole("checkbox", { name: "Show Business" }).check();
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/business=1/);
  await expect(page.getByRole("columnheader", { name: "Business" })).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(contact) })).toBeVisible();
  await page.goto(`/customers?q=${stamp}`);
  if (shots) await page.screenshot({ path: `${shots}/contact-list.png`, fullPage: true });
  await page.getByRole("checkbox", { name: `Select ${contact}` }).check();
  await page.getByText("Bulk actions").click();
  await page.getByRole("button", { name: "Archive selected" }).click();
  await expect(page.getByText("No contacts match.")).toBeVisible();
  await page.goto(`/customers?q=${stamp}&archived=1`);
  await expect(page.getByRole("row", { name: new RegExp(contact) })).toContainText("Archived");
});
