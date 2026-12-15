import { expect, test, type Page } from "@playwright/test";
import { login, switchCompany } from "./helpers";

const shots = process.env.SHOTS;

async function newDeal(page: Page, title: string, customer: string, source: string, phone: string) {
  await page.goto("/sales/list");
  await page.getByRole("button", { name: "New Lead" }).click();
  const d = page.getByRole("dialog", { name: "New lead" });
  await d.getByLabel("Deal name").fill(title);
  await d.getByLabel("Customer name").fill(customer);
  await d.getByLabel("Phone").fill(phone);
  await d.getByLabel("Lead source").fill(source);
  await d.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

test("sales list: filters and a saved preset, columns and a saved view, sorting, archive and re-open; the board filters too", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await switchCompany(page, "Bulldog");
  const stamp = Date.now();
  await newDeal(page, `Attic ${stamp}`, `Amy ${stamp}`, `SrcA ${stamp}`, "513-555-0187");
  await newDeal(page, `Basement ${stamp}`, `Ben ${stamp}`, `SrcB ${stamp}`, "513-555-0188");
  // The deal page shows who it's with: whoever made it.
  await expect(page.getByText(/Salesperson: /)).toBeVisible();

  await page.goto(`/sales/list?q=${stamp}`);
  const table = page.getByRole("form", { name: "Deals" });
  await expect(table.getByRole("row", { name: `Attic ${stamp}` })).toBeVisible();
  await expect(table.getByRole("row", { name: `Basement ${stamp}` })).toContainText(`SrcB ${stamp}`);
  await expect(page.getByText("Total deals: 2")).toBeVisible();

  // Filter by lead source, then save it as a preset.
  const bar = page.getByRole("form", { name: "Filter deals" });
  await bar.getByLabel("Lead source").selectOption(`SrcA ${stamp}`);
  await bar.getByRole("button", { name: "Go" }).click();
  await expect(page.getByText("Total deals: 1")).toBeVisible();
  await page.getByText("Save these filters as a preset").click();
  await page.getByRole("form", { name: "Save preset" }).getByLabel("Preset name").fill(`Preset ${stamp}`);
  await page.getByRole("button", { name: "Save preset" }).click();
  await expect(page).toHaveURL(/preset=/);
  await expect(page.getByLabel("Filter preset")).toHaveValue(/.+/);
  await expect(page.getByText("Total deals: 1")).toBeVisible();
  await page.getByRole("link", { name: "Reset" }).click();
  await expect(page.getByLabel("Filter preset")).toHaveValue("");

  // Columns: hide Email and Phone number, apply, then save as a view.
  await page.goto(`/sales/list?q=${stamp}`);
  await page.getByRole("button", { name: "Manage columns" }).click();
  const cols = page.getByRole("dialog", { name: "Manage columns" });
  await cols.getByRole("checkbox", { name: "Email" }).uncheck();
  await cols.getByRole("checkbox", { name: "Phone number" }).uncheck();
  await cols.getByRole("button", { name: "Move Deal name up" }).click();
  await cols.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cols=/);
  const head = page.getByRole("row").first();
  await expect(head.getByRole("link", { name: "Email" })).toHaveCount(0);
  await expect(head.getByRole("link", { name: "Deal name" })).toBeVisible();
  await page.getByRole("button", { name: "Manage columns" }).click();
  await cols.getByLabel("View name").fill(`View ${stamp}`);
  await cols.getByRole("button", { name: "Save view" }).click();
  await expect(page).toHaveURL(/view=/);
  await expect(head.getByRole("link", { name: "Phone number" })).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/sales-list.png`, fullPage: true });

  // Sort by deal name, newest letters first.
  await head.getByRole("link", { name: "Deal name" }).click();
  await head.getByRole("link", { name: /Deal name/ }).click();
  await expect(page.getByRole("row").nth(1)).toHaveAttribute("aria-label", `Basement ${stamp}`);

  // Archive one; it leaves the list and the board; Show archived + Re-open brings it back.
  await page.getByRole("checkbox", { name: `Select Basement ${stamp}` }).check();
  await page.getByText("Bulk actions").click();
  await page.getByRole("button", { name: "Archive selected" }).click();
  await expect(page.getByText("Total deals: 1")).toBeVisible();
  await page.goto(`/sales?q=${stamp}`);
  await expect(page.getByRole("link", { name: `Attic ${stamp}` })).toBeVisible();
  await expect(page.getByRole("link", { name: `Basement ${stamp}` })).toHaveCount(0);
  // The board takes the same filters.
  await page.getByRole("form", { name: "Filter deals" }).getByLabel("Lead source").selectOption(`SrcB ${stamp}`);
  await page.getByRole("form", { name: "Filter deals" }).getByRole("button", { name: "Go" }).click();
  await expect(page.getByRole("link", { name: `Attic ${stamp}` })).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/sales-board-filters.png` });

  await page.goto(`/sales/list?q=${stamp}&archived=1`);
  const archived = page.getByRole("row", { name: `Basement ${stamp}` });
  await expect(archived).toContainText("Archived");
  await archived.getByRole("button", { name: "Re-open" }).click();
  await expect(archived).toContainText("Open");
  const csv = await (await page.request.get(`/sales/list/export?q=${stamp}&cols=deal,source`)).text();
  expect(csv.replace(/^﻿/, "").split("\r\n")[0]).toBe("Deal name,Lead source");
  expect(csv).toContain(`Basement ${stamp},SrcB ${stamp}`);
});
