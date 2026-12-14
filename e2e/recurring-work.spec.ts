import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const easternToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

test("recurring work: set up on a customer, listed as due on Service plans, booked into a lead", async ({ page }) => {
  const stamp = Date.now();
  const name = `Repeat ${stamp}`;
  await login(page);
  const d = page.getByRole("dialog");

  await page.goto("/customers");
  await page.getByRole("button", { name: "Add customer" }).click();
  await d.getByLabel("Name").fill(name);
  await d.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByRole("button", { name: "Add an address" }).click();
  await d.getByLabel("Street").fill(`${String(stamp).slice(-4)} Elm St`);
  await d.getByRole("button", { name: "Add address" }).click();
  await expect(page.getByRole("heading", { name: new RegExp(`${String(stamp).slice(-4)} Elm St`) })).toBeVisible();

  await page.getByRole("navigation", { name: "Customer sections" }).getByRole("link", { name: "Service plans" }).click();
  const box = page.getByRole("region", { name: "Recurring work" });
  await box.getByRole("button", { name: "Set up recurring work" }).click();
  await d.getByLabel("What's the work?").fill(`Filter change ${stamp}`);
  await d.getByLabel("How often").selectOption("every3months");
  await d.getByLabel("First visit").fill(easternToday());
  await d.getByRole("button", { name: "Save" }).click();
  await expect(box).toContainText(`Filter change ${stamp}`);
  await expect(box).toContainText("Every 3 months");

  await page.goto("/plans");
  const row = page.getByRole("listitem").filter({ hasText: `Filter change ${stamp}` });
  await expect(row).toContainText(name);
  page.once("dialog", (dlg) => dlg.accept());
  await row.getByRole("button", { name: "Book it" }).click();
  await page.waitForURL(/\/leads\/[^/]+$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`Filter change ${stamp}`);
});
