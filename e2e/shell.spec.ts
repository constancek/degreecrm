import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const shots = process.env.SHOTS;

test("left menu, Create menu and Search records", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "Pipeline", exact: true })).toHaveAttribute("aria-current", "page");

  // Home: the office's first screen.
  await page.goto("/");
  await expect(page).toHaveURL(/\/home$/);
  await expect(menu.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("region", { name: "Today's schedule" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Estimates waiting for an answer" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/home-degree.png`, fullPage: true });
  if (shots) await page.screenshot({ path: `${shots}/shell-pipeline.png` });

  // Create → Customer opens the add-customer form.
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Lead", "Customer", "Crew member"]);
  if (shots) await page.screenshot({ path: `${shots}/shell-create.png` });
  await page.getByRole("menuitem", { name: "Customer" }).click();
  await expect(page.getByRole("dialog", { name: "Add customer" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Search records finds a seeded customer and their lead.
  await page.getByRole("searchbox", { name: "Search records" }).fill("Sarah Mitchell");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Search" })).toBeVisible();
  await expect(page.getByRole("region").or(page.locator("section")).filter({ hasText: "Customers" }).getByRole("link", { name: /Sarah Mitchell/ }).first()).toBeVisible();
  await expect(page.locator("section").filter({ hasText: "Leads and jobs" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/shell-search.png` });
  await page.getByRole("searchbox", { name: "Search for" }).fill("zzzz-nobody");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Nothing matches “zzzz-nobody”.")).toBeVisible();

  // The menu shrinks to icons and stays that way.
  await page.getByRole("button", { name: "Shrink the menu" }).click();
  await expect(page.getByRole("button", { name: "Open the menu" }).first()).toBeVisible();
  await page.reload();
  await expect(menu.getByRole("link", { name: "Customers" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/shell-narrow.png` });
  await page.getByRole("button", { name: "Open the menu" }).first().click();

  // Bulldog has its own menu and Create list.
  await page.getByRole("button", { name: "Bulldog" }).click();
  await expect(menu.getByRole("link", { name: "Invoices" })).toBeVisible();
  for (const title of ["Sales", "Jobs", "Documents", "Team"]) await expect(menu.getByRole("list", { name: title })).toBeVisible();
  await expect(page.getByRole("region", { name: "Open jobs" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/home-bulldog.png`, fullPage: true });
  await expect(menu.getByRole("link", { name: "Pipeline", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Lead", "Proposal", "Job", "Customer", "Business", "Crew member"]);
  await page.keyboard.press("Escape");
  if (shots) await page.screenshot({ path: `${shots}/shell-bulldog.png` });
  await page.getByRole("button", { name: "Degree" }).click();
  await expect(menu.getByRole("link", { name: "Pipeline", exact: true })).toBeVisible();

  // Phones: the menu slides in from the left and closes after picking a page.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/customers");
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "Open the menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  if (shots) await page.screenshot({ path: `${shots}/shell-phone-menu.png` });
  await drawer.getByRole("link", { name: "Calendar" }).click();
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL(/\/calendar/);
});

test("settings has its own left menu and opens one section at a time", async ({ page }) => {
  await login(page);
  await page.goto("/settings");
  const nav = page.getByRole("navigation", { name: "Settings sections" });
  await expect(nav.getByRole("link", { name: "Company" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Save company details" })).toBeVisible();
  await nav.getByRole("link", { name: "Sales tax" }).click();
  await expect(page.getByRole("heading", { name: "Sales tax rates" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save company details" })).toHaveCount(0);
  await nav.getByRole("link", { name: "Connections" }).click();
  await expect(page.getByRole("heading", { name: "Connect Claude" })).toBeVisible();
  await nav.getByRole("link", { name: "Automatic texts" }).click();
  await expect(page.getByRole("heading", { name: "Automatic texts" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Automatic texts" })).toHaveAttribute("aria-current", "page");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/settings.png`, fullPage: true });
});

test("techs only see Today, Calendar and Photos, and no search or Create", async ({ page }) => {
  await login(page, "tech1@example.com");
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link")).toHaveText(["Today", "Calendar", "Photos"]);
  await expect(page.getByRole("button", { name: "Create" })).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: "Search records" })).toHaveCount(0);
});
