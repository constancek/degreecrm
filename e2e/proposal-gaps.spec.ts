import { writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { ORIGIN, login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

test("Bulldog proposal lines: calculator, AI text, attachments and dragging; approve a change order on the proposal; invoice attachments", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog", "/home");
  await page.goto("/quotes?new=1");
  const d = page.getByRole("dialog");
  await d.getByLabel("New customer").check();
  await d.getByLabel("Customer name").fill(`Robin ${stamp}`);
  await d.getByLabel("Project name").fill(`Shower ${stamp}`);
  await d.getByRole("button", { name: "Create proposal" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Proposal BRG-P-\d+$/ })).toBeVisible();

  // The AI writes the name and text; the calculator fills the quantity.
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await d.getByRole("button", { name: "Write with AI" }).click();
  await d.getByLabel("Describe the work in a few words").fill("tile shower walls to the ceiling");
  await d.getByRole("button", { name: "Write it" }).click();
  await d.getByRole("button", { name: "Use this" }).click();
  await expect(d.getByLabel("Name")).not.toHaveValue("");
  await d.getByLabel("Name").fill("Shower tile");
  await d.getByLabel("Price ($)").fill("20");
  await d.getByText("Calculator", { exact: true }).click();
  await d.getByLabel("Length").fill("12");
  await d.getByLabel("Width").fill("7.5");
  await expect(d.getByLabel("Quantity", { exact: true })).toHaveValue("90");
  if (shots) await page.screenshot({ path: `${shots}/gaps-item.png` });
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Shower tile/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  await d.getByLabel("Name").fill("Glass door");
  await d.getByLabel("Price ($)").fill("900");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Glass door/ })).toBeVisible();

  // An attachment on one line.
  await page.getByRole("button", { name: "Attachments on Shower tile" }).click();
  await d.getByLabel("Add photos or PDFs").setInputFiles({ name: "tile.png", mimeType: "image/png", buffer: PNG });
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Attachments on Shower tile" })).toHaveText("1 attachment");
  await page.getByRole("button", { name: "Attachments on Glass door" }).click();
  await expect(d.getByRole("checkbox")).toHaveCount(1);
  if (shots) await page.screenshot({ path: `${shots}/gaps-line-files.png` });
  await d.getByRole("button", { name: "Cancel" }).click();

  // Drag the second line above the first.
  const from = (await page.getByRole("button", { name: "Drag Glass door to reorder" }).boundingBox())!;
  const to = (await page.getByRole("button", { name: "Drag Shower tile to reorder" }).boundingBox())!;
  await page.mouse.move(from.x + 8, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y - 20, { steps: 5 });
  await page.mouse.move(to.x + 8, to.y + 4, { steps: 10 });
  await page.mouse.up();
  const handles = page.getByRole("button", { name: /^Drag .* to reorder$/ });
  await expect(handles.first()).toHaveAccessibleName("Drag Glass door to reorder");
  await page.reload();
  await expect(handles.first()).toHaveAccessibleName("Drag Glass door to reorder");
  if (shots) await page.screenshot({ path: `${shots}/gaps-builder.png`, fullPage: true });

  await page.getByRole("button", { name: "Send: copy the link" }).click();
  const link = (await page.getByText(/\/q\/[\w-]+$/).first().textContent())!.replace(/^Link( copied)?: /, "");
  await page.getByRole("button", { name: "Approve without signature" }).click();
  await d.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Approved by Robin/ })).toBeVisible();

  // The customer sees the attachment on its line, and asks for more.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const c = await ctx.newPage();
  await c.goto(link);
  await expect(c.getByRole("list", { name: "Attachments for Shower tile" }).getByRole("img", { name: "tile.jpg" })).toBeVisible();
  await c.getByRole("button", { name: "Request Changes" }).click();
  await c.getByRole("dialog").getByRole("textbox").fill("Please add a niche");
  await c.getByRole("dialog").getByRole("button", { name: /Send/ }).click();
  await expect(c.getByRole("dialog")).toBeHidden();

  // The office sees it and writes the change order.
  await page.reload();
  const cos = page.getByRole("region", { name: "Change Orders" });
  await expect(cos.getByText(/Please add a niche/)).toBeVisible();
  if (shots) await cos.screenshot({ path: `${shots}/gaps-asked.png` });
  await cos.getByRole("button", { name: "New change order" }).click();
  if (await d.isVisible()) await d.getByRole("button", { name: /Create|Save/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Change Order BRG-CO-\d+$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add Item" }).click();
  await d.getByLabel("Name").fill("Shower niche");
  await d.getByLabel("Price ($)").fill("250");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: /^Shower niche/ })).toBeVisible();
  await page.getByRole("button", { name: "Send: copy the link" }).click();
  // Not just "Sent": that word is also a label on the page before anything is sent.
  await expect(page.getByText(/^Change order BRG-CO-\d+ sent for/)).toBeVisible();

  // Approved from the proposal's own page.
  await c.reload();
  await c.getByRole("button", { name: /^Approve change order BRG-CO-/ }).click();
  const s = c.getByRole("dialog");
  if (shots) await c.screenshot({ path: `${shots}/gaps-approve-co.png` });
  await s.getByLabel(/full name/i).fill("Robin Sample");
  await s.getByRole("button", { name: "Type", exact: true }).click();
  for (const box of await s.getByRole("checkbox").all()) await box.check();
  await s.getByRole("button", { name: /Approve|Sign/ }).last().click();
  await expect(c.getByRole("button", { name: /^Approve change order BRG-CO-/ })).toBeHidden();
  if (shots) await c.screenshot({ path: `${shots}/gaps-customer.png`, fullPage: true });

  // The approved change order's invoice, with an attachment, hidden line prices and a note only the office sees.
  await page.goto("/invoices");
  await page.getByRole("link", { name: /^BRG-INV-/ }).first().click();
  const files = page.getByRole("region", { name: "Attachments" });
  await files.getByRole("button", { name: "Add file" }).click();
  await d.getByLabel("File").setInputFiles({ name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 made-up test file") });
  await d.getByRole("button", { name: "Save" }).click();
  await expect(files.getByText("Customer sees it")).toBeVisible();
  await page.getByRole("region", { name: "Invoice details" }).getByRole("button", { name: "Edit" }).click();
  await d.getByLabel(/^Line item quantity only/).check();
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Hidden from the customer")).toBeVisible();
  // The change order's invoice opened (sent) when it was approved: its link is there already.
  await expect(page.getByRole("button", { name: "Get a link to send" })).toHaveCount(0);
  const invoiceLink = (await page.getByText(/\/i\/[\w-]+$/).textContent())!;
  await c.goto(invoiceLink);
  await expect(c.getByRole("link", { name: "plan.pdf" })).toBeVisible();
  await expect(c.getByRole("columnheader", { name: "Price" })).toBeHidden();
  if (shots) await c.screenshot({ path: `${shots}/gaps-invoice-customer.png`, fullPage: true });
  const pdf = await page.request.get(`${ORIGIN}${new URL(invoiceLink).pathname}/pdf`, { headers: { host: "go.localhost:3100" } });
  const body = await pdf.body();
  expect(body.subarray(0, 5).toString()).toBe("%PDF-");
  if (shots) await writeFile(`${shots}/gaps-invoice.pdf`, body);
  await files.getByRole("button", { name: "Hide plan.pdf" }).click();
  await expect(files.getByText("Office only")).toBeVisible();
  const note = page.getByRole("region", { name: "Company note" });
  await note.getByRole("button", { name: "Edit" }).click();
  await d.getByLabel("Only the office sees this").fill("Call before sending");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(note.getByText("Call before sending")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/gaps-invoice.png`, fullPage: true });
  await c.reload();
  await expect(c.getByRole("link", { name: "plan.pdf" })).toBeHidden();
  await expect(c.getByText("Call before sending")).toBeHidden();
  await ctx.close();
});
